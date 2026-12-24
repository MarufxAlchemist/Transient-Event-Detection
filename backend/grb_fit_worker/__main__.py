"""grb-fit-worker — drains core.grb_fit_jobs, one fit at a time.

    python -m grb_fit_worker

Single concurrency by design. A fit runs MultiNest over three detectors'
spectra; it is CPU-bound and the pipeline's own parallelism (`n_workers`) is
pinned to 1 here, so the useful unit of scaling is a second container, not a
second thread in this one.

The loop never dies of a job. A job that fails is recorded as failed with its
reason and the worker goes back to polling; only a database that cannot be
reached stops it.
"""

from __future__ import annotations

import logging
import os
import signal
import sys
import time
import traceback

import psycopg2

from . import db, pipeline_sync
from .pipeline_runner import FitInputError, run_fit, run_tres_fit
from .validation import validate_fit

LOG = logging.getLogger("grb-fit-worker")

POLL_INTERVAL = float(os.environ.get("GRB_FIT_POLL_INTERVAL_SECONDS", "15"))
DATA_BASE = os.environ.get("DATA_BASE")

_shutdown = False


def _request_shutdown(signum, _frame):
    """Finish the job in hand, then stop.

    A fit is minutes of downloads and sampling; aborting mid-way would leave
    the job 'running' forever with no worker holding it. `docker compose stop`
    sends SIGTERM and waits, so the graceful path is to stop claiming NEW work.
    """
    global _shutdown
    _shutdown = True
    LOG.info("signal %s received — finishing current job, then exiting", signum)


def _process_tint(conn, job: dict, event: dict) -> None:
    """Run and store one time-integrated fit."""
    started = time.monotonic()
    fit = run_fit(job=job, event=event, data_base=DATA_BASE)
    elapsed = time.monotonic() - started

    # Validation runs here, inside the same transaction as the fit, so a
    # stored fit is never briefly visible as "unevaluated" when it has in
    # fact been checked. A failure to validate must not lose the fit, so
    # the engine is defensive rather than allowed to abort the write.
    try:
        literature = db.load_literature(conn, job.get("grb_name") or event["event_id"])
        flags, checks_run = validate_fit(fit, literature)
    except Exception as exc:  # noqa: BLE001
        LOG.error("job %s: validation raised, storing fit unevaluated: %s", job["id"], exc)
        flags, checks_run = [], None

    fit_id = db.record_success(conn, job, fit, flags=flags, checks_run=checks_run)
    LOG.info(
        "job %s succeeded in %.1fs -> fit %s | dets=%s alpha=%.4g Ep=%.4g keV "
        "ep_constrained=%s key=%s | checks=%s flags=%s",
        job["id"], elapsed, fit_id, fit["fit_dets"], fit["alpha"],
        fit["ep_best"], fit["ep_constrained"], fit["hdf5_key"],
        len(checks_run) if checks_run is not None else "none",
        [f"{f['severity']}:{f['check_name']}" for f in flags],
    )


def _process_tres(conn, job: dict, event: dict) -> None:
    """Run and store one time-resolved fit — N slices, validated per slice.

    The literature comparison is deliberately NOT run against a slice: published
    values are time-integrated, so `validate_fit` is called with `literature=None`
    and its literature check simply does not fire. The other checks (Ep
    constrained, Band closure, Ep range, synchrotron regime) apply to each slice
    exactly as they do to an integrated fit.
    """
    started = time.monotonic()
    run = run_tres_fit(job=job, event=event, data_base=DATA_BASE)
    elapsed = time.monotonic() - started

    for s in run["slices"]:
        try:
            flags, checks_run = validate_fit(s, None)
        except Exception as exc:  # noqa: BLE001
            LOG.error(
                "job %s slice %s: validation raised, storing slice unevaluated: %s",
                job["id"], s.get("slice_idx"), exc,
            )
            flags, checks_run = [], None
        # Shape the flags for inline jsonb storage (camelCase keys, matching the
        # API/frontend), rather than the snake_case validate_fit returns.
        s["flags"] = [
            {
                "checkName": f["check_name"],
                "severity": f["severity"],
                "message": f["message"],
                "referenceUrl": f.get("reference_url"),
            }
            for f in flags
        ]
        s["checks_run"] = checks_run

    n = db.record_tres_success(conn, job, run["slices"])
    LOG.info(
        "job %s succeeded in %.1fs -> %s tres slice(s) | dets=%s window=%s–%ss "
        "n_requested=%s key=%s",
        job["id"], elapsed, n, run["fit_dets"], run["t1"], run["t2"],
        run["n_slices_requested"], run["slices"][0]["hdf5_key"] if run["slices"] else "none",
    )


def process_one(conn) -> bool:
    """Claim and process a single job. True if one was found."""
    job = db.claim_job(conn, pipeline_sync.current_pipeline_sha())
    if job is None:
        return False

    LOG.info(
        "claimed job %s (event_pk=%s event_id=%s model=%s dets=%s nlive=%s attempt=%s)",
        job["id"], job["event_pk"], job["event_id"], job["model"],
        job["detector_cfg"], job["nlive"], job["attempts"],
    )

    try:
        event = db.load_event(conn, job["event_pk"])
        if event is None:
            raise FitInputError(
                f"Event {job['event_pk']} not found — it was deleted after the "
                "job was enqueued."
            )

        if job["mode"] == "tresolved":
            _process_tres(conn, job, event)
        else:
            _process_tint(conn, job, event)
    except FitInputError as exc:
        # Expected, actionable, and not a bug: bad or missing inputs.
        LOG.warning("job %s failed: %s", job["id"], exc)
        db.record_failure(conn, job["id"], str(exc))
    except Exception as exc:  # noqa: BLE001 — the loop must survive anything
        LOG.error("job %s failed: %s", job["id"], exc)
        db.record_failure(
            conn, job["id"], f"{type(exc).__name__}: {exc}\n{traceback.format_exc()}"
        )
    return True


def process_pipeline_sync(conn) -> bool:
    """Claim and resolve a single pipeline sync/rollback request. True if found.

    Only ever attempted when process_one() found no fit job to claim (see
    main()'s loop) — a sync never runs concurrently with a fit.
    """
    request = db.claim_pipeline_sync(conn)
    if request is None:
        return False

    LOG.info("claimed pipeline %s request %s", request["action"], request["id"])
    try:
        if request["action"] == "rollback":
            result = pipeline_sync.rollback(target_sha=request.get("to_sha"))
        else:
            result = pipeline_sync.sync_pipeline()
        db.finish_pipeline_sync(
            conn, request["id"],
            status=result.status, from_sha=result.from_sha,
            to_sha=result.to_sha, message=result.message,
        )
        LOG.info(
            "pipeline request %s finished: %s (%s -> %s)",
            request["id"], result.status, result.from_sha, result.to_sha,
        )
    except pipeline_sync.SyncError as exc:
        LOG.warning("pipeline request %s refused: %s", request["id"], exc)
        db.finish_pipeline_sync(
            conn, request["id"],
            status=exc.status, from_sha=pipeline_sync.get_active_sha(),
            to_sha=None, message=str(exc),
        )
    except Exception as exc:  # noqa: BLE001 — the loop must survive anything
        LOG.error("pipeline request %s failed: %s", request["id"], exc)
        db.finish_pipeline_sync(
            conn, request["id"],
            status="failed", from_sha=pipeline_sync.get_active_sha(),
            to_sha=None, message=f"{type(exc).__name__}: {exc}",
        )
    return True


def main() -> int:
    logging.basicConfig(
        level=os.environ.get("GRB_FIT_LOG_LEVEL", "INFO").upper(),
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
        stream=sys.stdout,
    )
    signal.signal(signal.SIGTERM, _request_shutdown)
    signal.signal(signal.SIGINT, _request_shutdown)

    active_sha = pipeline_sync.current_pipeline_sha()
    LOG.info(
        "starting | poll=%ss DATA_BASE=%s pipeline=%s",
        POLL_INTERVAL, DATA_BASE, active_sha or "unset",
    )

    conn = db.connect()
    try:
        if active_sha:
            try:
                db.record_active_pipeline(conn, active_sha)
            except psycopg2.Error as exc:
                # Only the dashboard label depends on this; never block fits on it.
                conn.rollback()
                LOG.warning("could not record the active pipeline release: %s", exc)
        while not _shutdown:
            try:
                worked = process_one(conn)
            except psycopg2.Error as exc:
                # The database went away. Drop the connection and retry — this
                # is the one failure the loop cannot record anywhere.
                LOG.error("database error, reconnecting: %s", exc)
                try:
                    conn.close()
                except Exception:
                    pass
                time.sleep(POLL_INTERVAL)
                conn = db.connect()
                continue

            if not worked and not _shutdown:
                try:
                    worked = process_pipeline_sync(conn)
                except psycopg2.Error as exc:
                    LOG.error("database error, reconnecting: %s", exc)
                    try:
                        conn.close()
                    except Exception:
                        pass
                    time.sleep(POLL_INTERVAL)
                    conn = db.connect()
                    continue

            if not worked and not _shutdown:
                time.sleep(POLL_INTERVAL)
    finally:
        try:
            conn.close()
        except Exception:
            pass
    LOG.info("stopped")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
