#!/usr/bin/env python3
"""check_integration.py — the AstroSentinel ⇄ GRB-pipeline integration contract.

WHAT THIS IS
────────────
The import-level half of the contract check, run while the worker image is
built (``docker/Dockerfile.grb-fit-worker``)::

    python check_integration.py --root /opt/multi-GRB

It IMPORTS every pipeline module ``backend/grb_fit_worker/pipeline_runner.py``
uses and asserts the names and call signatures that module depends on — nothing
more, so a pipeline is never rejected for changing code the worker does not
touch, and nothing less, so a rename or a missing dependency fails the build
rather than a job.

HOW IT RELATES TO multi-GRB'S OWN CHECKER
─────────────────────────────────────────
multi-GRB ships ``scripts/check_integration.py`` itself. That one is static: it
parses the source and imports nothing, so it can judge a fetched release before
any of its code runs, and it is the gate ``pipeline_sync.py`` uses. It cannot
notice a package this image lacks. This one can, so the build runs both. It is
kept outside the pipeline checkout so it never replaces upstream's file.
"""

from __future__ import annotations

import argparse
import importlib
import inspect
import json
import os
import sys
from dataclasses import dataclass


@dataclass
class Check:
    name: str
    ok: bool
    required: bool
    detail: str


def _sig_params(obj) -> set[str]:
    """Parameter names of a callable, ``self`` stripped. {} if uninspectable."""
    try:
        params = set(inspect.signature(obj).parameters)
    except (TypeError, ValueError):
        return set()
    params.discard("self")
    return params


def _check_import(module: str, attrs: tuple[str, ...], required: bool = True) -> list[Check]:
    """Import ``module`` and confirm each of ``attrs`` is present on it."""
    try:
        mod = importlib.import_module(module)
    except Exception as exc:  # noqa: BLE001 — any import failure is a contract break
        return [Check(f"import {module}", False, required, f"{type(exc).__name__}: {exc}")]

    checks = [Check(f"import {module}", True, required, "ok")]
    for attr in attrs:
        present = hasattr(mod, attr)
        checks.append(
            Check(
                f"{module}.{attr}",
                present,
                required,
                "ok" if present else "attribute missing",
            )
        )
    return checks


def _check_callable_params(
    module: str, name: str, needs: tuple[str, ...], required: bool = True
) -> Check:
    """Confirm ``module.name`` is callable and accepts every parameter in ``needs``.

    A callable that takes ``**kwargs`` reports no named parameters via
    ``inspect.signature``; in that case the check passes, since the worker's
    keyword arguments would be accepted at runtime anyway.
    """
    try:
        mod = importlib.import_module(module)
    except Exception as exc:  # noqa: BLE001
        return Check(f"{module}.{name}({', '.join(needs)})", False, required, f"import failed: {exc}")

    obj = mod
    for part in name.split("."):
        obj = getattr(obj, part, None)
    if obj is None:
        return Check(f"{module}.{name}({', '.join(needs)})", False, required, "not found")
    if not callable(obj):
        return Check(f"{module}.{name}({', '.join(needs)})", False, required, "not callable")

    accepts_var_kw = any(
        p.kind is inspect.Parameter.VAR_KEYWORD
        for p in inspect.signature(obj).parameters.values()
    ) if _sig_params(obj) is not None else False

    have = _sig_params(obj)
    missing = sorted(set(needs) - have)
    ok = accepts_var_kw or not missing
    return Check(
        f"{module}.{name}({', '.join(needs)})",
        ok,
        required,
        "ok" if ok else f"missing parameters: {missing}",
    )


def _check_pathlayout_attrs(*attrs: str) -> Check:
    """``GRBContext(...).paths`` must expose the path attributes the worker reads."""
    name = f"PathLayout.{{{', '.join(attrs)}}}"
    try:
        layout = importlib.import_module("pipeline.paths").PathLayout
        missing = [a for a in attrs if not hasattr(layout, a)]
        return Check(name, not missing, True, "ok" if not missing else f"missing: {missing}")
    except Exception as exc:  # noqa: BLE001
        return Check(name, False, True, f"{type(exc).__name__}: {exc}")


def run_checks() -> list[Check]:
    checks: list[Check] = []

    # ── The exact imports pipeline_runner.py performs ────────────────────────
    checks += _check_import("pipeline.constants", ("DATA_BASE",))
    checks += _check_import("pipeline.context", ("GRBContext",))
    checks += _check_import("pipeline.fitting", ("extract_params", "resolve_fit_dets"))
    checks += _check_import(
        "pipeline.paths", ("active_fit_dir", "extraction_fingerprint", "fit_fingerprint")
    )
    checks += _check_import("pipeline.runner", ("GRBPipelineRunner",))
    # grb_config sits at the pipeline root and resolves via the worker's
    # PYTHONPATH; GRBContext.from_name and the curated catalog depend on it.
    checks += _check_import("grb_config", ())

    # ── Call signatures the worker relies on ─────────────────────────────────
    checks.append(
        _check_callable_params(
            "pipeline.context", "GRBContext",
            ("name", "ra", "dec", "utc", "det_mode", "t1", "t2", "data_base"),
        )
    )
    checks.append(
        _check_callable_params(
            "pipeline.runner", "GRBPipelineRunner",
            ("n_workers", "model_name", "nlive", "include_bgo"),
        )
    )
    checks.append(
        _check_callable_params(
            "pipeline.fitting", "extract_params",
            ("model_name", "mode", "nlive", "include_bgo"),
        )
    )
    checks.append(
        _check_callable_params("pipeline.fitting", "resolve_fit_dets", ("include_bgo",))
    )
    checks.append(
        _check_callable_params(
            "pipeline.paths", "fit_fingerprint", ("ctx", "model_name", "nlive"),
        )
    )

    # GRBPipelineRunner.load(ctx) / .run(ctx, stages=...) are instance methods;
    # check them off the class.
    try:
        runner_cls = importlib.import_module("pipeline.runner").GRBPipelineRunner
        for meth, needs in (("load", ()), ("run", ("stages",))):
            fn = getattr(runner_cls, meth, None)
            if fn is None or not callable(fn):
                checks.append(Check(f"GRBPipelineRunner.{meth}", False, True, "missing"))
            else:
                missing = sorted(set(needs) - _sig_params(fn))
                checks.append(
                    Check(
                        f"GRBPipelineRunner.{meth}({', '.join(needs)})",
                        not missing,
                        True,
                        "ok" if not missing else f"missing parameters: {missing}",
                    )
                )
    except Exception as exc:  # noqa: BLE001
        checks.append(Check("GRBPipelineRunner methods", False, True, f"{type(exc).__name__}: {exc}"))

    checks.append(_check_pathlayout_attrs("bayspec_tintegrated_path", "bayspec_data"))

    # ── Time-resolved fits (run_tres_fit) ────────────────────────────────────
    checks.append(
        _check_callable_params(
            "pipeline.runner", "GRBPipelineRunner.run",
            ("stages", "slice_mode", "slice_params"),
        )
    )
    checks.append(_check_pathlayout_attrs("bayspec_tresolved_path"))

    return checks


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--json", action="store_true", help="emit machine-readable JSON")
    parser.add_argument("--root", required=True, help="pipeline checkout to check")
    args = parser.parse_args(argv)

    # Put the checkout first so ``import pipeline`` resolves its own
    # compatibility shim rather than anything on an inherited sys.path.
    root = os.path.abspath(args.root)
    if not os.path.isdir(root):
        parser.error(f"--root is not a directory: {root}")
    sys.path.insert(0, root)

    checks = run_checks()
    failed_required = [c for c in checks if c.required and not c.ok]
    ok = not failed_required

    if args.json:
        print(json.dumps({
            "ok": ok,
            "contract": "astrosentinel-grb-fit-worker/v1",
            "checks": [
                {"name": c.name, "ok": c.ok, "required": c.required, "detail": c.detail}
                for c in checks
            ],
            "failed_required": [c.name for c in failed_required],
        }, indent=2))
    else:
        for c in checks:
            mark = "ok " if c.ok else "FAIL"
            tag = "" if c.required else " (info)"
            print(f"[{mark}] {c.name}{tag}: {c.detail}")
        print()
        print("PASS" if ok else f"FAIL — {len(failed_required)} required check(s) failed")

    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
