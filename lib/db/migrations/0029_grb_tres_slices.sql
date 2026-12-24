-- Time-resolved spectral fits (multi-GRB `mode='tresolved'`).
--
-- A time-resolved run fits one spectrum per time slice, so it has no single
-- integrated alpha/Ep — which is why it does NOT get a core.grb_spectral_fits
-- row (every parameter column there is NOT NULL and would have to be
-- fabricated). Instead each slice is a real fit over a real [t_start, t_stop]
-- and lands as one core.grb_tres_slices row, keyed to the JOB that produced the
-- run. The run's provenance (model, detectors, pipeline SHA, timestamps) lives
-- on the grb_fit_jobs row.

-- ── grb_fit_jobs: distinguish a tres request, and carry its slice count ───────
ALTER TABLE core.grb_fit_jobs
  ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'tintegrated';
COMMENT ON COLUMN core.grb_fit_jobs.mode IS
  'tintegrated (one spectrum over [t1,t2]) or tresolved (one per equal-width slice).';

-- Number of equal-width slices for a tresolved job (slice_mode=equal, n_equal).
-- NULL for a tintegrated job. A deterministic scheme is used deliberately: it
-- needs no prior light-curve extraction and the slicing is stated, not guessed.
ALTER TABLE core.grb_fit_jobs
  ADD COLUMN IF NOT EXISTS n_slices integer;
COMMENT ON COLUMN core.grb_fit_jobs.n_slices IS
  'tresolved only: number of equal-width slices to split [t1,t2] into. NULL for tintegrated.';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_grb_fit_jobs_mode'
  ) THEN
    ALTER TABLE core.grb_fit_jobs
      ADD CONSTRAINT chk_grb_fit_jobs_mode
      CHECK (mode IN ('tintegrated', 'tresolved'));
  END IF;
END $$;

-- n_slices is present iff the job is tresolved, and a tres fit needs >= 2 slices
-- to be a time series at all. Keeps the two columns in step rather than letting
-- a tintegrated job carry a slice count or a tres job carry none.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_grb_fit_jobs_n_slices'
  ) THEN
    ALTER TABLE core.grb_fit_jobs
      ADD CONSTRAINT chk_grb_fit_jobs_n_slices
      CHECK (
        (mode = 'tintegrated' AND n_slices IS NULL)
        OR (mode = 'tresolved' AND n_slices >= 2)
      );
  END IF;
END $$;

-- ── core.grb_tres_slices: one row per fitted time slice ───────────────────────
CREATE TABLE IF NOT EXISTS core.grb_tres_slices (
  id bigserial PRIMARY KEY,

  -- The run this slice belongs to. ON DELETE CASCADE: pruning a job's slices
  -- with it is correct — unlike a tintegrated fit, a tres slice has no meaning
  -- apart from the run that produced it.
  job_id bigint NOT NULL REFERENCES core.grb_fit_jobs (id) ON DELETE CASCADE,
  event_pk bigint NOT NULL REFERENCES core.events (id) ON DELETE CASCADE,
  event_id text NOT NULL,

  -- 1-based slice index and its window [s, relative to trigger]. The pipeline
  -- numbers slices from 1; t_start/t_stop come straight from ctx.time_slices.
  slice_idx integer NOT NULL,
  t_start double precision NOT NULL,
  t_stop double precision NOT NULL,

  model text NOT NULL,
  detector_cfg text NOT NULL,
  fit_dets text[] NOT NULL,
  include_bgo boolean NOT NULL,
  nlive integer NOT NULL,

  -- Fitted parameters, asymmetric 1-sigma OFFSETS (interval = [v-low, v+high]),
  -- exactly as the tintegrated fit stores them. Each slice is a genuine fit, so
  -- the same NOT NULL rules apply: alpha, Ep and amplitude are always produced.
  alpha double precision NOT NULL,
  alpha_low double precision NOT NULL,
  alpha_high double precision NOT NULL,
  -- NULL = the fitted model has no high-energy index (CPL family), not zero.
  beta double precision,
  beta_low double precision,
  beta_high double precision,
  ep_best double precision NOT NULL,
  ep_low double precision NOT NULL,
  ep_high double precision NOT NULL,
  amplitude double precision NOT NULL,
  vfv_best double precision,
  vfv_low double precision,
  vfv_high double precision,

  -- Ep prior diagnostics (same meaning as grb_spectral_fits): false = the
  -- posterior ran into a prior edge, so Ep is an artefact of the prior; NULL =
  -- the model has no Ep parameter.
  ep_constrained boolean,
  log_ep_hits_prior_low boolean,
  log_ep_hits_prior_high boolean,

  -- Per-slice validation, stored inline rather than in core.grb_validation_flags
  -- (which is fit-scoped to grb_spectral_fits). checks_run lists the checks that
  -- executed for this slice; flags holds the findings verbatim as
  -- [{checkName,severity,message,referenceUrl}]. Literature comparison is NOT
  -- run per slice: published values are time-integrated.
  checks_run text[],
  flags jsonb NOT NULL DEFAULT '[]'::jsonb,

  -- Provenance (one HDF5 file per burst; the tres key is the bare model name or
  -- model_fp), and the full extract_params row for this slice verbatim.
  hdf5_path text,
  hdf5_key text,
  fit_dir text,
  fit_fingerprint text,
  extraction_fingerprint text,
  pipeline_version text,
  raw_params jsonb NOT NULL,

  fit_timestamp timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),

  -- A slice index appears at most once per run.
  CONSTRAINT grb_tres_slices_job_slice_uniq UNIQUE (job_id, slice_idx)
);

COMMENT ON TABLE core.grb_tres_slices IS
  'One fitted time slice of a time-resolved (tresolved) GRB spectral fit run. Keyed to the grb_fit_jobs row; no grb_spectral_fits parent (a tres run has no single integrated spectrum).';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_grb_tres_slices_window'
  ) THEN
    ALTER TABLE core.grb_tres_slices
      ADD CONSTRAINT chk_grb_tres_slices_window CHECK (t_stop > t_start);
  END IF;
END $$;

-- "slices of a run, in order" — the tres read endpoint.
CREATE INDEX IF NOT EXISTS grb_tres_slices_job_idx
  ON core.grb_tres_slices (job_id, slice_idx);
-- "latest tres run for an event" — the endpoint finds the newest job, then its
-- slices via the index above.
CREATE INDEX IF NOT EXISTS grb_tres_slices_event_idx
  ON core.grb_tres_slices (event_pk, created_at DESC);
