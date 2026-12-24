# GRB Spectral Fit Integration (fermi-gbm-analysis)

Status as of **2026-09-15**: complete, verified end to end, committed on
`feature/astro-colibri-v2`. This is the closeout record for the eight-phase
integration (Phases 0–7) of the
[`fermi-gbm-analysis`](https://github.com/Kamil-Nadaf/fermi-gbm-analysis) pipeline — heapy extraction, bayspec
PGSTAT, MultiNest nested sampling — into AstroSentinel.

It records where the implementation departed from the original brief and why,
the end-to-end evidence, and everything found but deliberately left unfixed, so
none of it has to be re-derived.

> **Superseded in part on 2026-12-12 — see § 0 below.** The pipeline was
> repointed from `fermi-gbm-analysis` (mirror `@e36c171`) to its
> successor **`multi-GRB`**. Everything in §§ 1–7 about the fit *contract*
> (runner API, HDF5 keys, asymmetric offsets, validation thresholds) still
> holds — the import contract is preserved by multi-GRB's `pipeline/` shim —
> but the repo URL, the pinned SHA and the dependency pins have changed.

---

## 0. multi-GRB repoint (2026-12-12)

### What changed

| | before | after |
|---|---|---|
| Repo | `MarufxAlchemist/fermi-gbm-analysis-mirror` | `Kamil-Nadaf/multi-GRB` (needs a token, see below) |
| Pinned SHA | `e36c1711…` | `1f2a478c…` on 2026-12-12, now `fb6adc55f50415eb2f5130623a4225180c9eb423` (2026-12-24) |
| `bayspec` | `0.3.14` | `0.4.5` |
| `arviz` | unpinned (1.x) | `arviz<1` (mandatory for bayspec 0.4.x) |
| `healpy` | — | **added** (see below) |
| `heapyx` | `0.2.1` | `0.2.1` (unchanged) |
| Baked checkout | `/opt/fermi-gbm-analysis` | `/opt/multi-GRB` (+ `GRB_PIPELINE_BAKED_DIR`) |

multi-GRB is the superset successor: the same heapy/bayspec/MultiNest
time-integrated fit the worker already drives, plus time-resolved fits,
LAT/Swift/Konus/EP products, GW+EM and host-galaxy search. The worker's import
surface (`GRBContext`, `GRBPipelineRunner.load/.run`, `extract_params`,
`resolve_fit_dets`, `pipeline.paths.*`, `pipeline.constants.DATA_BASE`,
`grb_config`) is preserved by multi-GRB's root `pipeline/` compatibility shim
and was confirmed by a static signature sweep and by the contract check (below).

### Why `healpy` is the only added dependency

The root shim eagerly imports every submodule, and `pipeline.subthreshold.localize`
/ `.plot_skymap` do `import healpy` at module top level. So `from pipeline.runner
import GRBPipelineRunner` — the worker's first pipeline import — needs healpy or
it raises `ModuleNotFoundError` before any fit starts. A top-level-import sweep of
the whole pipeline tree found healpy to be the ONLY external dependency the eager
shim needs that the image did not already carry; gwpy/pycbc/astroquery/swifttools
are imported lazily inside functions the worker never calls, so they stay out.

### Re-pin to `fb6adc5` (2026-12-24)

Twelve upstream commits after the first multi-GRB pin. What matters here:

- **`beta` changed meaning.** Its value and errors are now the 16/50/84 posterior
  quantiles, as `alpha` and `Ep` already were. The maximum-likelihood value is
  kept as `beta_ml` in `raw_params`. Do not compare a stored `beta` across this
  boundary without checking `pipeline_version`.
- **An older fit can move on disk.** The model folder now always holds the current
  fingerprint's fit, and an earlier fit with another fingerprint moves to
  `versions/<fingerprint>/`. `fit_dir` on an older row can therefore stop pointing
  at that row's fit. `fit_fingerprint` still identifies it.
- **Fits stay serial.** Upstream can run one fit across MPI ranks, but only if
  `mpiexec`, `mpi4py` and `libmultinest_mpi` are all present. This image has none.
- **The build needs a GitHub token.** Anonymous access to multi-GRB returns 404
  (checked 2026-12-24). Set `GRB_PIPELINE_GIT_TOKEN` in `.env` to a read-only
  token before `docker compose build grb-fit-worker`; it is passed as a build
  secret and is not stored in the image.
- **No new dependency** for the modules the worker imports.

Two worker faults that would have hidden an update were fixed at the same time,
both in `pipeline_sync.py`:

- The release store outlives the image, and its `current` link used to win over a
  rebuilt image, so a re-pin had no effect on a server that already had a store.
  A new baked SHA is now activated on first start. Restarting the same image
  still keeps a synced or rolled-back release.
- Between jobs only `pipeline.*` was dropped from memory. In multi-GRB that
  package only aliases `Code.*`, so after a runtime sync the old code would have
  kept running under the new SHA. All of the checkout's modules are dropped now.

The worker also records the release it starts on in `core.grb_pipeline_syncs`, so
the dashboard's "active" label is right without a runtime sync.

### The contract checks

multi-GRB has shipped its own `scripts/check_integration.py` and
`docs/INTEGRATION_CONTRACT.md` since contract 1.0.0, so runtime sync works
against upstream directly and no longer needs a fork. There are two checks:

| | upstream `scripts/check_integration.py` | `docker/grb-pipeline-contract/check_integration.py` |
|---|---|---|
| How | static, imports nothing | imports the modules the worker uses |
| Catches | renamed or changed functions | the same, plus a package the image lacks |
| Runs | image build, and every runtime sync | image build |

Either one failing fails the image build.

### Cold-fit verification (2026-12-24)

Image built with `--no-cache` at `fb6adc5`, then three jobs run through the real
worker and queue on an empty data volume (`nlive=400`, NaI only). The pipeline
source came from a local clone at that commit, not from GitHub with a token.

| Burst, window | Model | Ours | Published |
|---|---|---|---|
| GRB 190829A, 0–4 s | CPL | α −1.40 (+0.11/−0.11), Ep 124 (+35/−20) keV | GCN 25575: −1.41 ± 0.08, 130 ± 20 keV |
| GRB 150514A, 0–11.3 s | Band | α −1.54 (+0.08/−0.07), Ep 83 (+10/−8) keV, β −3.9 (+1.3/−1.4), `beta_ml` −2.52 | GCN 17819: −1.34 ± 0.07, 73 ± 6 keV, −2.51 ± 0.17 |
| GRB 190829A, 0–4 s, 3 slices | CPL | Ep 231, 92, 67 keV | none stored |

No validation flag was raised. α for GRB 150514A sits about 1.9σ from the
published value, and no check compares α. β there is poorly constrained, so its
median sits far below the maximum-likelihood value.

The same three jobs at the default `nlive=1000`, also on empty volumes, gave the
same answers:

| Burst, window | Model | Result |
|---|---|---|
| GRB 190829A, 0–4 s | CPL | α −1.40 (+0.10/−0.10), Ep 124 (+36/−20) keV |
| GRB 150514A, 0–11.3 s | Band | α −1.54 (+0.08/−0.07), Ep 82 (+11/−9) keV, β −3.8 (+1.2/−1.5), `beta_ml` −2.44 |
| GRB 190829A, 0–4 s, 3 slices | CPL | Ep 244 (+353/−85), 94 (+44/−18), 68 (+75/−15) keV |

A burst from the live feed, GRB819685368 (trigger 2026-12-23), was also fitted over
its catalog T90 interval, −3.072 to 12.288 s: CPL, α 0.17 (+0.36/−0.31), Ep 153
(+20/−15) keV, with the informational `alpha_synchrotron_regime` flag. There is no
published fit to compare it with.

For any later change to the image, repeat this: a `--no-cache` build, then a fit
with `DATA_BASE/GRBs/GRB_<name>/{data,geometry}` deleted and the raw TTE kept.

### Time-resolved spectral fits (built 2026-12-12, cold-fit verified 2026-12-24)

multi-GRB's `spectra_tres`/`fit_tres` stages and `extract_params(mode='tresolved')`
(one row **per slice**, carrying `t_start`/`t_stop` + the same `alpha`/`Ep`/`vFv`
columns) are now wired end to end — the Ep/α **evolution** across the burst,
versus the single integrated point. Verified
by the cold fit above and by opening the panel in a browser on its results. The design
deliberately avoids fabrication: a tres run has no single integrated spectrum, so
it does NOT create a `grb_spectral_fits` row — each slice is its own record.

Files, by layer:

1. **Schema** — `0029_grb_tres_slices.sql` + `lib/db/src/schema/grbFits.ts`:
   adds `mode`/`n_slices` to `grb_fit_jobs` (CHECK: tres ⇒ n_slices ≥ 2, tint ⇒
   NULL) and a new `core.grb_tres_slices` table keyed to the **JOB** (not a
   `grb_spectral_fits` parent — that table's param columns are NOT NULL and a
   tres run has no integrated values to put there). Each slice carries the same
   typed param columns + `raw_params`, plus inline `checks_run`/`flags` (the
   fit-scoped `grb_validation_flags` can't reference a slice).
2. **Worker** — `pipeline_runner.run_tres_fit()` runs
   `stages='geometry,spectra_tres,fit_tres'` with `slice_mode='equal'`,
   `n_equal=n_slices` — equal-width slicing is chosen because it needs no prior
   light-curve extraction and is a *stated* scheme, not one inferred from the
   data. `db.record_tres_success()` writes all slices + flips the job in one
   transaction; `__main__._process_tres` validates each slice via the unchanged
   `validate_fit` (literature=None — published values are integrated). `fit_tres`
   is ~3× `fit_tint` per slice; single concurrency stays.
3. **API** — `GET /events/:id/tres-slices` (unauth `:id` read) returns the latest
   run's slices in order; `POST /events/:id/fit-jobs` gained `mode` + `nSlices`
   with the same inline validation + mode-aware dedup.
4. **Frontend** — `SpectralFitPanel.tsx` gained an Ep(t) evolution plot (SVG,
   asymmetric error bars, unconstrained slices drawn hollow/amber) + a per-slice
   table, and a mode/slice-count toggle in the request form. Theme-safe colours.

Remaining ideas (not built): Bayesian-block slicing (`slice_mode='bb_snr'`, needs
a prior LC extraction stage), and the broader multi-instrument/GW/host verticals.

---

## 1. What exists now

| Layer | Files |
|---|---|
| Schema | `lib/db/migrations/0025_grb_spectral_fits.sql`, `0026_grb_fit_job_window.sql`, `0027_grb_validation_state.sql`; `lib/db/src/schema/grbFits.ts` |
| Validation engine | `backend/grb_fit_worker/validation.py`; `backend/tests/test_grb_validation.py` (23 tests) |
| Worker | `backend/grb_fit_worker/` (`__main__`, `db`, `pipeline_runner`); `docker/Dockerfile.grb-fit-worker` |
| Ingestion trigger | `artifacts/api-server/src/lib/grbFitGate.ts` (+ 9 tests), `grbFitEnqueue.ts`; hook in `kafkaConsumer.ts` |
| API | `artifacts/api-server/src/routes/grbFits.ts` |
| Frontend | `artifacts/astro-sentinel/src/components/SpectralFitPanel.tsx` on the event detail page |
| Deployment | `grb-fit-worker` service and `grb_fit_data` volume in `docker-compose.yml` |

Four tables: `core.grb_fit_jobs` (queue), `core.grb_spectral_fits`,
`core.grb_validation_flags`, `core.grb_literature_refs` (3 seeded GCN references).

Routes:

| Method | Path | Auth |
|---|---|---|
| `GET` | `/events/:id/spectral-fits` | none |
| `GET` | `/events/:id/validation` | none |
| `GET` | `/events/:id/fit-status` | none |
| `GET` | `/events/:id/gbm-catalog` | none |
| `POST` | `/events/:id/fit-jobs` | required; `t1`/`t2` mandatory |

Pipeline pinned at `e36c1711d939f6a3acc0cfc7ca954c3841ea2896`, with
`bayspec==0.3.14` and `heapyx==0.2.1` pinned explicitly (see §2, Phase 2b).

**The pipeline is cloned from a mirror, not upstream.** Upstream
(`github.com/Kamil-Nadaf/fermi-gbm-analysis`) stopped being publicly reachable
during this integration — see §5. The image now clones
[`MarufxAlchemist/fermi-gbm-analysis-mirror`](https://github.com/MarufxAlchemist/fermi-gbm-analysis-mirror),
which holds the author's history up to the pinned SHA exactly as authored (MIT
license unchanged, no commits added). The reasoning is in the comment block at
the top of `docker/Dockerfile.grb-fit-worker`.

---

## 2. Divergences from the original brief

Phase 0 existed because the brief was written against an assumed API. Most of
what follows is the cost of that assumption being wrong in ways that would have
failed silently.

### Phase 0 — Repo recon

- **The runner returns a mutated context, not a result.**
  `GRBPipelineRunner.run()` returns the mutated `GRBContext`; stages are an
  argument (`stages="geometry,spectra_tint,fit_tint"`), not methods. Results are
  read back off the context and the HDF5 store.
- **Errors are asymmetric offsets, and half the brief's fields do not exist.**
  No `log_likelihood`, `beta`, `norm` or `E_peak_keV`. The real schema is
  `alpha`/`alpha_low`/`alpha_high`/`alpha_ml`, `A`, `Ep_best`/`Ep_low`/`Ep_high`/
  `sigma_Ep`, `vFv_*`, `ep_constrained` and the `log_Ep` prior flags. The
  `_low`/`_high` values are **1σ offsets**, not interval bounds — every layer
  treats them that way and the UI says so.
- **One shared HDF5 file per burst.** All fits share
  `<GRB>_bayspec_data.h5`, keyed `tint_{model}_{name}` (or
  `tint_{model}_{fp}_{name}` when versioned); the brief's `vFv_Ep_bayspec` key
  does not exist. The schema stores both `hdf5_path` and `hdf5_key`.

### Phase 1 — Schema

- **Two-tier storage**: typed columns for what is queried, `raw_params` JSONB
  for everything the extractor emitted, because the parameter set is
  model-dependent.
- **`beta` is nullable**: the CPL family has no high-energy index. The UI shows
  `N/A (cpl has no β)`, never `0`.
- **Prior-hit flags are first-class columns** (`ep_constrained`,
  `log_ep_hits_prior_low/high`), so unconstrained fits are findable in SQL.

### Phase 2 / 2b — Worker and its dependencies

- **Live bursts have no catalog entry.** `GRBContext.from_name()` resolves only
  the 8 curated bursts. Real alerts need `GRBContext(...)` built directly from
  RA/Dec/UTC with `det_mode="auto"`. This was the blocking issue, found in source
  and verified on a real event before any other Phase 2 work.
- **psycopg2, not asyncpg** — the repo's existing Python client.
- **Two undeclared hard dependencies**: `cartopy` (module-level import in
  `heapy.geos.geometry`, would have failed every job) and `ipython_genutils`
  (cold-extraction path only — invisible on a cached re-run).
- **Pinning the pipeline SHA does not pin its dependencies.** bayspec floated to
  0.4.0 and broke against arviz 1.3.0 (`module 'arviz' has no attribute 'waic'`).
- **Host hazards**: Git-Bash/MSYS rewrote `-e DATA_BASE=/workspace/data` into a
  Windows path; Python's block-buffered stdout under `docker exec | tee` made a
  working fit look hung. Neither affects the compose deployment path (re-checked
  under a true cold start).

### Phase 3 — Ingestion trigger

- **The brief's enqueue condition can never fire.** It gated on fluence and T90
  and fitted `[0, t90]`, but `t90` is NULL on every event in this database.
  Replaced with a **feasibility** gate: GRB, first notice, not a retraction,
  RA/Dec present, T90 > 0. Auto-enqueue therefore currently never happens, which
  is correct: the queue never fills with jobs guaranteed to fail.
- **An explicit fit window became a schema requirement** (migration 0026).

### Phase 4–5 — API and panel

- **`epPrior` is surfaced top-level**, and the validation route was built not to
  depend on Phase 6 existing.
- **Two live fabricated-data bugs were found and removed**: `SpectralFit.tsx` and
  `SpectralComparison.tsx` displayed invented parameters and an invented AIC
  table for every event. Both now show honest empty states, and the dashboard's
  Spectral Fit tab is gated to GRBs at the type level.

### Phase 6 — Validation engine

- **An empty flag list is ambiguous.** It cannot distinguish "checks ran and
  found nothing" from "checks never ran". Migration 0027 adds `checks_run` and
  `evaluated_at`.
- **An inapplicable check is omitted, never recorded as passed** — band closure
  for a model with no β, literature comparison without a reference.
- **The synchrotron check is INFO, not a warning**: α > −2/3 favours a
  photospheric origin; it is not a bad fit.
- **Checks compare the fit's 1σ interval, not its point estimate.** A real
  GRB150514A fit (α = −1.508 +0.076/−0.077) sat 0.008 past the fast-cooling
  limit with 1σ straddling it; flagging it would have been an artefact. Every
  numeric threshold cites its source; anything uncitable was left out.

### Phase 7 — Smoke verification

- **Two NaI detectors are not guaranteed.** Geometry selection returned one NaI
  for the test burst and the pipeline refused (`<2 detectors for tint fit`). A
  legitimate gate; the re-fit form's `nai_bgo` option is the documented remedy.

---

## 3. Phase 7 end-to-end evidence

Every job was submitted through `POST /events/2/fit-jobs` — the endpoint the
re-fit form calls — on a stack brought up from destroyed volumes. No row was
inserted by hand.

| Job | Model | Detectors | State | Wall | β stored | Checks | Outcome |
|---|---|---|---|---|---|---|---|
| 1 | cpl | nai_only | failed | 356 s | — | — | <2 NaI; error stored verbatim, no retry |
| 2 | cpl | nai_bgo | succeeded | 41 s | NULL | 3 | α = −0.437, Ep unconstrained |
| 3 | band | nai_bgo | succeeded | 42 s | −5.369 | 4 | band closure ran and passed |
| 4 | sbpl | nai_bgo | succeeded | 42 s | present | 4 | α = −0.445 |

Every real fit returned **Ep unconstrained**, and the system said so rather than
presenting 27.42 keV as a measurement. That is the behaviour the validation
engine exists for.

### Latency under worker load

| Measurement | Worker busy (~100% CPU) | Worker idle |
|---|---|---|
| event → broadcast (enqueue cost) | 0.14 µs | 0.14 µs |
| `/healthz` p50 | 7.31 ms | 9.51 ms |
| `/api/events` p50 / p95 | 13.61 / 32.55 ms | 13.69 / 26.15 ms |
| `/api/events/stats` p95 | 45.16 ms | 19.60 ms |

Medians are unaffected; only the p95 tail widens, bounded under 50 ms. The worker
holds **no locks** on `core.events` or any GRB table while fitting (claim, then
commit before the fit), so contention is host CPU only.

---

## 4. Found and not fixed

| # | Item | Status |
|---|---|---|
| 1 | **Fit job status is invisible.** `GET /events/:id/spectral-fits` returns completed fits only; pending, running, failed and never-queued render identically. Job 1 above failed after six minutes and the UI could say nothing. | **Fixed** 2026-12-24, see § 8 |
| 2 | **Fits are not re-evaluated when checks are added.** `checks_run` is written once (`backend/grb_fit_worker/db.py`, `record_success`), so older fits keep a stale list that looks current. | Open |
| 3 | **The upstream pipeline's T90 gate** was left untouched on instruction — it is vendored at a pinned SHA and belongs upstream. | Open, upstream |
| 4 | **`DerivedParameters.tsx` mislabelled event types and split long/short on fluence.** | **Fixed** in `b6150e8` / `ac95066` |

Item 4's fix surfaced further follow-ups — `dashboard.tsx`'s separate type
labels, the unconditional GW "Compact binary" label, and Einstein Probe alerts
ingested as `GRB` — recorded in
[`dashboard-classification-fixes.md`](dashboard-classification-fixes.md).

---

## 5. Pre-commit re-verification (2026-09-15)

Re-run against the working tree exactly as committed, because many changes had
landed since Phase 2 was last tested.

| Check | Result |
|---|---|
| api-server tests | **278 / 278 pass**, including the 9 feasibility-gate tests |
| Backend tests | 428 pass / 18 fail. A clean worktree of the pre-integration commit gives 405 pass / **the identical 18 failures**; the +23 are the validation tests. All 18 are circular-parsing tests failing on the optional `circular_parser` package being absent from the test interpreter — pre-existing, unrelated. |
| Frontend typecheck | 17 errors — identical to the recorded baseline |
| api-server typecheck | 23 errors, **none in any integration file** — all in untouched routes, notifications and scripts |
| Library typecheck (includes the new schema) | 0 errors |
| Commit grouping | 0 forward references across the commit sequence |
| Cold `docker compose up --build` | Correct ordering, 28 migrations from zero, 4 GRB tables, 3 literature refs, `DATA_BASE=/workspace/data` uncorrupted. Worker/api-server/schema `COPY` layers hit cache — BuildKit keys those on file content, so the source is byte-identical to the Phase 7 build. |
| End-to-end fit via `POST /events/2/fit-jobs` | **Succeeded in 551 s** including a fresh HEASARC download. α = −0.350 (+1.49/−1.15), Ep = 26.6 keV unconstrained, 3 checks, one INFO flag; both GET routes reflect it. Consistent with Phase 7 (α = −0.437) within each run's 1σ — nested sampling is stochastic. |

### The upstream repository went private

A `--no-cache` rebuild of the worker resolved every scientific dependency fresh
with the same key versions (`bayspec 0.3.14`, `heapyx 0.2.1`, `arviz 1.3.0`), then
**failed cloning the pipeline**:

```
git clone https://github.com/Kamil-Nadaf/fermi-gbm-analysis.git
fatal: could not read Username for 'https://github.com': No such device or address
```

`Kamil-Nadaf/fermi-gbm-analysis` returned 404 anonymously and no longer appeared
among the account's public repositories; no renamed public copy existed. It had
been cloned successfully in Phases 0 and 7. Cached builds kept working, which is
exactly what hid it — every build since then had silently depended on a local
layer cache.

The fix follows what the Dockerfile's own comment had always named as the
mitigation — mirror, don't unpin. The Phase 0 clone (full history, `fsck` clean)
was pushed as `e36c171` to `refs/heads/main` of the public mirror
`MarufxAlchemist/fermi-gbm-analysis-mirror`: 8 commits, all by the original
author, nothing added or rewritten, MIT license intact. An anonymous clone and
checkout of the pinned SHA from the mirror yields a tree identical to the Phase 0
clone. `GRB_PIPELINE_REPO` points at the mirror; `GRB_PIPELINE_SHA` is unchanged,
so every stored fit still traces to the same code.

**Verified with a genuine cold build:** `docker compose build --no-cache
grb-fit-worker` against the mirror succeeded in 771 s with no credentials. All 15
RUN/COPY steps executed fresh — the clone step ran live from the mirror in 6 s
rather than from cache — and the image imports the pipeline and its
dependencies, reports `GRB_PIPELINE_VERSION=e36c171…`, and carries the LICENSE.

**Worth doing separately from the technical fix:** the original author, Kamil
Nadaf, appears to share a surname with this project's owner, so it may be worth
asking them directly why the repository went private — whether that was
deliberate, whether a public mirror is acceptable to them, and whether upstream
will return. The mirror solves reproducibility; it does not answer those.

---

## 6. Operating notes

- **The worker image clones the pipeline from the mirror**
  (`GRB_PIPELINE_REPO` in `docker/Dockerfile.grb-fit-worker`). Never unpin
  `GRB_PIPELINE_SHA`; if upstream returns, change only the repo URL.
- **Compose needs `POSTGRES_PASSWORD_URLENC`** (the URL-encoded password; see
  `.env.example`) in the environment for every `docker compose` command.
- **Worker has no healthcheck by design**: no port, and a probe timing out
  mid-fit would restart the container and orphan its job as `running`.
- **`grb_fit_data` holds downloads and fit products.** Wiping it orphans
  `hdf5_path`/`fit_dir`; database rows keep their `raw_params`.
- **Manual `docker run` from Git Bash** needs `MSYS_NO_PATHCONV=1`, or
  `DATA_BASE` is rewritten into a Windows path.
- **A failed fit is never retried automatically.** Resubmit through the re-fit
  form; if the error names `<2 detectors`, choose `nai_bgo`.
- **Local host ports** (15173 / 18000 / 55432) come from a gitignored
  `docker-compose.override.yml`, not the repository.

## 7. Runtime pipeline sync (`cloud/grb-pipeline-sync`)

### 7.1 Why

Picking up a new `fermi-gbm-analysis` commit meant rebuilding
`docker/Dockerfile.grb-fit-worker` — a ~13-minute image build touching heapy, bayspec
and MultiNest layers nothing about the pipeline change touched. This lets the
worker pull a new commit into its own data volume and switch to it between fit
jobs, with rollback, while keeping the same correctness guarantees a pinned
image gave for free.

### 7.2 Why the worker does this, not the API

The API server has neither git, the scientific dependency stack, nor the data
volume. The worker has all three, and it is the only process that ever touches
the pipeline checkout. So the API only ever inserts a `pending` row into
`core.grb_pipeline_syncs`; the worker claims it between fit jobs (its poll loop
is single-threaded, so a sync is only attempted in an iteration where no fit
job was claimed) and writes back the outcome.

### 7.3 Release store layout

```
$GRB_PIPELINE_RELEASES_DIR/            (default /workspace/pipeline-releases)
    releases/<full-sha>/               one checkout per synced commit
    current -> releases/<full-sha>     swapped with os.replace(), atomic
    .activations.json                  ordered log of every activated sha
    .baked_pins.json                   the dependency-pin snapshot this image was built with
```

On first run, with no `current` symlink yet, the store bootstraps from the
image's own baked-in checkout at `/opt/fermi-gbm-analysis`, so a worker that
has never synced still has a well-formed release store.

### 7.4 Sync flow — fetch, verify, activate; all or nothing

1. Fetch `GRB_PIPELINE_REF`, resolve the full SHA.
2. Already have a release at that SHA — no-op, `up_to_date`.
3. **Dependency-pin gate**: diff the fetched release's pin manifest
   (`requirements.txt` / `environment.yml` / `pyproject.toml`) against this
   image's baked snapshot. Any change — added, removed or changed pin — is
   refused as `needs_image_rebuild`, naming exactly what changed. No amount of
   worker-side cleverness substitutes for a rebuild when the new commit needs
   a dependency this image does not have.
4. **Contract check**: run `scripts/check_integration.py --json` as a
   subprocess from inside the fetched checkout — never imported into the
   worker's own interpreter. Missing the script refuses the sync
   (`contract_check_missing`) unless `GRB_PIPELINE_ALLOW_NO_CONTRACT=1`. A
   nonzero exit refuses it as `contract_check_failed`.
5. Only once both checks pass: atomic swap of `current`, then prune old
   releases beyond `GRB_PIPELINE_KEEP` (the active and previous release are
   always kept).

Any failure before step 5 leaves `current` and the release store exactly as
found.

### 7.5 Provenance

Each claimed fit job is stamped with `core.grb_fit_jobs.pipeline_sha`, the
release active at claim time (read fresh, not cached) — carried through to
`core.grb_spectral_fits.pipeline_version` on the stored fit. A sync that lands
between two jobs takes effect on the very next claim with no worker restart;
cached `pipeline.*` submodules are evicted before each job so a changed
release is actually re-imported.

### 7.6 Runbook

- Trigger a sync: `POST /api/grb-pipeline/sync` (auth required). Check
  progress: `GET /api/grb-pipeline/status` (public read).
- Roll back to the previous release: `POST /api/grb-pipeline/rollback` with an
  empty body. Roll back to a specific known release: `{"sha": "<full 40-char
  sha>"}` — the API rejects a SHA this worker has not already held.
- `needs_image_rebuild` means exactly that: rebuild
  `docker/Dockerfile.grb-fit-worker` with the new pin set before retrying the sync.
- The git token (`GRB_PIPELINE_GIT_TOKEN`) is read fresh from the environment
  for the one authenticated clone, never logged, never persisted to the
  release store, and stripped from the subprocess environment of both the
  clone and the contract check.
- Env vars and the `grb_pipeline_releases` volume are wired in
  `docker-compose.yml`; see `.env.example` for the full list.

## 8. Fit status, light curves and T90 (2026-12-24)

**Why a fit is missing.** `GET /events/:id/fit-status` returns one state and a
message: `no_position`, `no_window`, `not_requested`, `queued`, `running`,
`failed`, `stuck` (running for over two hours), `worker_not_running` or `fitted`.
The rules are in `artifacts/api-server/src/lib/grbFitStatus.ts`. The dashboard's
"Pipeline PENDING" label was fixed text, connected to nothing; it now shows this
state.

The worker has no heartbeat. `worker_not_running` is inferred from work left
pending for over two minutes while nothing runs, so with an empty queue a stopped
worker is not reported.

**Placeholder positions.** Exactly RA 0, Dec 0 is refused by the API, the
auto-enqueue gate and the worker. The Fermi/SVOM parser now stores it as unknown;
rows saved earlier still hold (0, 0) and are treated as having no position.

**T90.** Real-time notices carry none. HEASARC's `fermigbrst` table has it, with
its start time, once the GBM team has measured the burst.
`GET /events/:id/gbm-catalog` looks the burst up by trigger time (within 10 s). The
event page shows the value beside the notice's own and offers it as the fit window.
It is not written to `core.events` and does not queue fits by itself.

The window is `[t90_start, t90_start + t90]`. T90 often starts before the trigger,
so `[0, t90]` would be the wrong interval.

**Light curves.** The prompt-emission panel was also fixed text. It now shows the
GBM quicklook images HEASARC publishes for the trigger. The optical panel is a
separate problem: Astro-COLIBRI has answered 401, "please provide a valid uid", to
every request since at least 2026-12-24.
