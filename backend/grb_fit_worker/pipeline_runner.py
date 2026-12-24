"""Invoke the fermi-gbm-analysis pipeline for one job.

This module owns everything that knows about the pipeline's real API, which was
established by reading its source and running it end to end (Phase 0), not from
documentation:

  * ``GRBPipelineRunner(n_workers, model_name, nlive, fixed_params, force,
    include_bgo)`` — ``.run()`` returns the MUTATED ``GRBContext``, not a
    results object. Stage names (geometry / spectra_tint / fit_tint / params)
    are arguments, not attributes of a return value.
  * Fit products land on disk under a fingerprinted directory tree; the fitted
    parameters are read back by calling ``extract_params(ctx, ...)`` separately,
    which returns a one-row DataFrame AND appends it to the shared per-GRB HDF5
    file.
  * ``extract_params`` emits asymmetric error OFFSETS (``alpha_low`` is a
    distance below ``alpha``, not a bound) and no ``log_likelihood``.

Non-catalog bursts
------------------
``GRBContext.from_name()`` resolves only the eight curated bursts in the
pipeline's ``grb_config.py``. Every real GCN burst is built here instead by
constructing ``GRBContext`` directly from RA/Dec/UTC with ``det_mode='auto'``,
which routes detector selection through ``suggest_detectors()`` — ranking all
14 detectors by angle to the source and taking the closest NaI pair plus the
closest BGO.
"""

from __future__ import annotations

import math
import os
from typing import Any


class FitInputError(Exception):
    """The job cannot be fitted as specified, and no retry would help."""


def _clean(value: Any) -> Any:
    """NaN/inf -> None, numpy scalar -> Python float.

    pandas represents a missing parameter as NaN, which is NOT None: it would
    pass an ``IS NOT NULL`` check, fail the schema's numeric CHECK constraints
    in confusing ways, and — worst — serialise into ``raw_params`` as the bare
    token ``NaN``, which is not valid JSON and which Postgres rejects on insert.
    Every value leaving this module goes through here.
    """
    if value is None:
        return None
    try:
        f = float(value)
    except (TypeError, ValueError):
        return value
    if math.isnan(f) or math.isinf(f):
        return None
    return f


def _opt_bool(row: dict, key: str) -> bool | None:
    """Pipeline flag -> tri-state boolean.

    The pipeline writes these as 1.0/0.0 floats. Absent is NOT False: a model
    with no Ep parameter emits no ``ep_constrained`` at all, and recording that
    as False would assert the fit hit a prior edge it never had.
    """
    value = _clean(row.get(key))
    return None if value is None else bool(value)


def require_position_and_time(event: dict) -> None:
    """Refuse an event whose position or trigger time is missing or a placeholder.

    Exactly (0, 0) is what a notice carries before it has a position. A fit there
    would pick detectors for the wrong part of the sky and still return plausible
    numbers. The API refuses these too; this covers jobs queued any other way.
    """
    for field in ("ra", "dec", "utc"):
        if event.get(field) is None:
            raise FitInputError(
                f"Event {event.get('event_id')!r} has no {field}; a fit needs a "
                "sky position and a trigger time to select detectors and "
                "generate a response."
            )
    if float(event["ra"]) == 0.0 and float(event["dec"]) == 0.0:
        raise FitInputError(
            f"Event {event.get('event_id')!r} is at RA 0, Dec 0, which is the "
            "placeholder for a missing position; refusing to fit it."
        )


def build_context(
    *,
    name: str,
    ra: float,
    dec: float,
    utc: str,
    t1: float,
    t2: float,
    data_base: str | None = None,
):
    """A GRBContext for a burst the pipeline's catalog has never heard of.

    ``det_mode='auto'`` is the whole point: the curated catalog rows carry
    hand-picked ``sel_dets``, and a live burst has none, so detectors must be
    selected geometrically from the spacecraft attitude at trigger time.

    ``data_base`` goes through the constructor so ``__post_init__`` builds the
    PathLayout from it; setting it afterwards would leave paths pointing at the
    import-time default.
    """
    from pipeline.constants import DATA_BASE
    from pipeline.context import GRBContext

    return GRBContext(
        name=name,
        ra=float(ra),
        dec=float(dec),
        utc=utc,
        det_mode="auto",
        t1=float(t1),
        t2=float(t2),
        data_base=data_base or DATA_BASE,
    )


def resolve_window(job: dict, event: dict) -> tuple[float, float]:
    """Decide the time-integrated fit window, or refuse.

    Order: the job's explicit window, else [0, t90], else fail. There is no
    third fallback on purpose — fitting a guessed interval would produce
    real-looking parameters for a window nobody chose.
    """
    if job.get("t1") is not None and job.get("t2") is not None:
        return float(job["t1"]), float(job["t2"])

    t90 = event.get("t90")
    if t90 is not None and float(t90) > 0:
        return 0.0, float(t90)

    raise FitInputError(
        "No fit window: job has no t1/t2 and event "
        f"{event.get('event_id')!r} has no t90. A time-integrated fit is "
        "defined over an interval; refusing to invent one."
    )


def run_fit(*, job: dict, event: dict, data_base: str | None = None) -> dict:
    """Run one fit and return a row shaped for core.grb_spectral_fits.

    Raises FitInputError for inputs that cannot be fitted, and lets pipeline
    exceptions propagate — the caller records either as a job failure.
    """
    from . import pipeline_sync

    with pipeline_sync.activate_for_job() as pipeline_sha:
        from pipeline.fitting import extract_params, resolve_fit_dets
        from pipeline.paths import active_fit_dir, extraction_fingerprint, fit_fingerprint
        from pipeline.runner import GRBPipelineRunner

        require_position_and_time(event)

        t1, t2 = resolve_window(job, event)
        model = job["model"]
        nlive = int(job["nlive"])
        include_bgo = job["detector_cfg"] == "nai_bgo"

        # The pipeline names the on-disk directory after this, so it must be
        # stable per event. The catalog name when we have one, else the GCN id.
        name = job.get("grb_name") or event["event_id"]

        ctx = build_context(
            name=name,
            ra=event["ra"],
            dec=event["dec"],
            utc=event["utc"],
            t1=t1,
            t2=t2,
            data_base=data_base,
        )

        runner = GRBPipelineRunner(
            n_workers=1,          # single concurrency by design
            model_name=model,
            nlive=nlive,
            include_bgo=include_bgo,
        )

        # load() = retrieve TTE/poshist + resolve_detectors(). With
        # det_mode='auto' this is where a non-catalog burst gets its detectors.
        ctx = runner.load(ctx)
        if not ctx.sel_dets or len(ctx.sel_dets) < 2:
            raise FitInputError(
                f"Detector auto-selection produced {ctx.sel_dets!r} for {name}; a "
                "spectral fit needs at least two."
            )

        # 'params' is deliberately omitted: run() would call extract_params and
        # discard the DataFrame, so we call it ourselves below and keep the result.
        runner.run(ctx, stages="geometry,spectra_tint,fit_tint")

        df = extract_params(
            ctx, model_name=model, mode="tintegrated", nlive=nlive, include_bgo=include_bgo
        )
        if df is None or len(df) == 0:
            raise FitInputError(
                f"extract_params returned nothing for {name}; the fit produced no "
                "posterior to summarise."
            )

        row = {k: _clean(v) for k, v in df.iloc[0].to_dict().items()}

        # Recompute the fit's on-disk identity exactly the way the pipeline
        # does, rather than reconstructing the key format by hand —
        # extract_params switches between two key spellings depending on
        # whether the fit landed in the canonical directory or a versioned one.
        fit_dets = resolve_fit_dets(ctx, include_bgo=include_bgo)
        fit_fp = fit_fingerprint(ctx, model, {}, nlive, fit_dets=fit_dets)
        model_root = os.path.join(ctx.paths.bayspec_tintegrated_path, model)
        fit_dir = active_fit_dir(model_root, fit_fp, f"canonical_fit_{model}")
        hdf5_key = (
            f"tint_{model}_{ctx.name}"
            if fit_dir == model_root
            else f"tint_{model}_{fit_fp}_{ctx.name}"
        )

        return {
            "model": model,
            "detector_cfg": job["detector_cfg"],
            "mode": "tintegrated",
            "fit_dets": list(fit_dets),
            "include_bgo": include_bgo,
            "nlive": nlive,
            "t1": t1,
            "t2": t2,
            # Asymmetric OFFSETS, stored exactly as produced. Converting these
            # to bounds would silently misstate every uncertainty downstream.
            "alpha": row.get("alpha"),
            "alpha_low": row.get("alpha_low"),
            "alpha_high": row.get("alpha_high"),
            "beta": row.get("beta"),
            "beta_low": row.get("beta_low"),
            "beta_high": row.get("beta_high"),
            "ep_best": row.get("Ep_best"),
            "ep_low": row.get("Ep_low"),
            "ep_high": row.get("Ep_high"),
            "amplitude": row.get("A"),
            "vfv_best": row.get("vFv_best"),
            "vfv_low": row.get("vFv_low"),
            "vfv_high": row.get("vFv_high"),
            "ep_constrained": _opt_bool(row, "ep_constrained"),
            "log_ep_hits_prior_low": _opt_bool(row, "log_Ep_hits_prior_low"),
            "log_ep_hits_prior_high": _opt_bool(row, "log_Ep_hits_prior_high"),
            "hdf5_path": ctx.paths.bayspec_data,
            "hdf5_key": hdf5_key,
            "fit_dir": fit_dir,
            "fit_fingerprint": fit_fp,
            "extraction_fingerprint": extraction_fingerprint(ctx),
            "pipeline_version": pipeline_sha,
            "raw_params": row,
            "sel_dets": list(ctx.sel_dets),
        }


def _slice_row(row: dict, *, model: str, detector_cfg: str, fit_dets: list,
               include_bgo: bool, nlive: int, hdf5_path, hdf5_key, fit_dir,
               fit_fp, ext_fp, pipeline_sha) -> dict:
    """Map one ``extract_params(mode='tresolved')`` row to a grb_tres_slices row.

    The posterior column names are the SAME as the time-integrated fit
    (``Ep_best``, ``A``, ``vFv_best`` …) — the tresolved DataFrame just adds
    ``slice``/``t_start``/``t_stop`` and emits one such row per slice. The
    param keys below deliberately match ``run_fit``'s output so the existing
    ``validate_fit`` runs over a slice unchanged.
    """
    clean = {k: _clean(v) for k, v in row.items()}
    return {
        "slice_idx": int(row["slice"]),
        "t_start": _clean(row.get("t_start")),
        "t_stop": _clean(row.get("t_stop")),
        "model": model,
        "detector_cfg": detector_cfg,
        "fit_dets": list(fit_dets),
        "include_bgo": include_bgo,
        "nlive": nlive,
        "alpha": clean.get("alpha"),
        "alpha_low": clean.get("alpha_low"),
        "alpha_high": clean.get("alpha_high"),
        "beta": clean.get("beta"),
        "beta_low": clean.get("beta_low"),
        "beta_high": clean.get("beta_high"),
        "ep_best": clean.get("Ep_best"),
        "ep_low": clean.get("Ep_low"),
        "ep_high": clean.get("Ep_high"),
        "amplitude": clean.get("A"),
        "vfv_best": clean.get("vFv_best"),
        "vfv_low": clean.get("vFv_low"),
        "vfv_high": clean.get("vFv_high"),
        "ep_constrained": _opt_bool(row, "ep_constrained"),
        "log_ep_hits_prior_low": _opt_bool(row, "log_Ep_hits_prior_low"),
        "log_ep_hits_prior_high": _opt_bool(row, "log_Ep_hits_prior_high"),
        "hdf5_path": hdf5_path,
        "hdf5_key": hdf5_key,
        "fit_dir": fit_dir,
        "fit_fingerprint": fit_fp,
        "extraction_fingerprint": ext_fp,
        "pipeline_version": pipeline_sha,
        "raw_params": clean,
    }


def run_tres_fit(*, job: dict, event: dict, data_base: str | None = None) -> dict:
    """Run a time-resolved fit and return a run dict with one entry per slice.

    Unlike ``run_fit`` this splits ``[t1, t2]`` into ``n_slices`` equal-width
    slices (pipeline ``slice_mode='equal'``) and fits each one. Equal-width is
    chosen on purpose: it needs no prior light-curve extraction and the slicing
    is a stated scheme, not something inferred from the data that could vary
    run to run. A run of N slices has no single integrated spectrum, so the
    result is a list of slice rows, not a fit row.

    Raises FitInputError for inputs that cannot be fitted; pipeline exceptions
    propagate to the caller as a job failure.
    """
    from . import pipeline_sync

    with pipeline_sync.activate_for_job() as pipeline_sha:
        from pipeline.fitting import extract_params, resolve_fit_dets
        from pipeline.paths import active_fit_dir, extraction_fingerprint, fit_fingerprint
        from pipeline.runner import GRBPipelineRunner

        require_position_and_time(event)

        t1, t2 = resolve_window(job, event)
        model = job["model"]
        nlive = int(job["nlive"])
        include_bgo = job["detector_cfg"] == "nai_bgo"

        n_slices = job.get("n_slices")
        if n_slices is None or int(n_slices) < 2:
            raise FitInputError(
                f"A time-resolved fit needs n_slices >= 2; job has {n_slices!r}."
            )
        n_slices = int(n_slices)

        name = job.get("grb_name") or event["event_id"]

        ctx = build_context(
            name=name, ra=event["ra"], dec=event["dec"], utc=event["utc"],
            t1=t1, t2=t2, data_base=data_base,
        )

        runner = GRBPipelineRunner(
            n_workers=1, model_name=model, nlive=nlive, include_bgo=include_bgo,
        )

        ctx = runner.load(ctx)
        if not ctx.sel_dets or len(ctx.sel_dets) < 2:
            raise FitInputError(
                f"Detector auto-selection produced {ctx.sel_dets!r} for {name}; a "
                "spectral fit needs at least two."
            )

        # slice_mode='equal' + n_equal splits [t1, t2] without needing a light
        # curve; the runner resolves ctx.time_slices before extraction.
        runner.run(
            ctx,
            stages="geometry,spectra_tres,fit_tres",
            slice_mode="equal",
            slice_params={"n_equal": n_slices},
        )

        df = extract_params(
            ctx, model_name=model, mode="tresolved", nlive=nlive, include_bgo=include_bgo
        )
        if df is None or len(df) == 0:
            raise FitInputError(
                f"extract_params returned no slices for {name}; the time-resolved "
                "fit produced no posteriors to summarise."
            )

        fit_dets = resolve_fit_dets(ctx, include_bgo=include_bgo)
        fit_fp = fit_fingerprint(ctx, model, {}, nlive, fit_dets=fit_dets)
        model_root = os.path.join(ctx.paths.bayspec_tresolved_path, model)
        tres_root = active_fit_dir(model_root, fit_fp, f"canonical_fit_{model}")
        # extract_params keys the tresolved HDF5 group on the bare model name
        # when it wrote to the canonical directory, else on model_fp.
        hdf5_key = model if tres_root == model_root else f"{model}_{fit_fp}"
        ext_fp = extraction_fingerprint(ctx)

        slices = [
            _slice_row(
                r,
                model=model,
                detector_cfg=job["detector_cfg"],
                fit_dets=fit_dets,
                include_bgo=include_bgo,
                nlive=nlive,
                hdf5_path=ctx.paths.bayspec_data,
                hdf5_key=hdf5_key,
                fit_dir=os.path.join(tres_root, f"slice_{int(r['slice']):02d}"),
                fit_fp=fit_fp,
                ext_fp=ext_fp,
                pipeline_sha=pipeline_sha,
            )
            for r in df.to_dict(orient="records")
        ]

        return {
            "model": model,
            "detector_cfg": job["detector_cfg"],
            "nlive": nlive,
            "include_bgo": include_bgo,
            "t1": t1,
            "t2": t2,
            "n_slices_requested": n_slices,
            "n_slices_fitted": len(slices),
            "fit_fingerprint": fit_fp,
            "extraction_fingerprint": ext_fp,
            "pipeline_version": pipeline_sha,
            "sel_dets": list(ctx.sel_dets),
            "fit_dets": list(fit_dets),
            "slices": slices,
        }
