/**
 * grbFitStatus.ts — says WHY an event has, or does not have, a spectral fit.
 *
 * Pure: the route loads the rows, this decides what they mean, so every state
 * is unit-testable without a database.
 *
 * HOW "WORKER NOT RUNNING" IS KNOWN
 * ─────────────────────────────────
 * The worker has no heartbeat, so this is inferred, and only where the evidence
 * is conclusive. An idle worker polls every 15 s and takes the oldest pending
 * row, so work that has waited for minutes while nothing is running means no
 * worker is taking it. With an empty queue there is no evidence either way, and
 * nothing is claimed.
 */

import { hasUsablePosition } from "./grbFitGate";

/** Far above the worker's 15 s poll, so an ordinary wait is never misreported. */
export const WORKER_STALLED_AFTER_MS = 2 * 60 * 1000;

/**
 * A job still 'running' after this long has almost certainly lost its worker:
 * nothing resets the row when a worker is killed mid-fit.
 */
export const JOB_STUCK_AFTER_MS = 2 * 60 * 60 * 1000;

export type FitState =
  | "not_applicable"
  | "fitted"
  | "running"
  | "stuck"
  | "queued"
  | "worker_not_running"
  | "failed"
  | "no_position"
  | "no_window"
  | "not_requested";

export interface FitJobSummary {
  id: string;
  status: string;
  model: string;
  mode: string;
  requestedAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  error: string | null;
}

/** What the whole queue looks like: fit jobs and pipeline syncs together. */
export interface QueueSnapshot {
  oldestPendingAt: Date | null;
  /** Start of the most recent work still marked running. */
  runningSince: Date | null;
  /** Last time a worker started or finished anything. */
  lastActivityAt: Date | null;
}

export interface FitStatusInput {
  eventType: string;
  ra: number | null;
  dec: number | null;
  t90: number | null;
  hasFit: boolean;
  latestJob: FitJobSummary | null;
  queue: QueueSnapshot;
  now: Date;
}

export interface FitStatus {
  state: FitState;
  message: string;
}

export function isWorkerStalled(queue: QueueSnapshot, now: Date): boolean {
  if (!queue.oldestPendingAt) return false;
  if (
    queue.runningSince &&
    now.getTime() - queue.runningSince.getTime() < JOB_STUCK_AFTER_MS
  ) {
    return false;
  }
  // A long fit makes the next job wait. Count from when the worker was last
  // seen doing something, so the moment between two jobs is not a stall.
  const waitingSince = Math.max(
    queue.oldestPendingAt.getTime(),
    queue.lastActivityAt?.getTime() ?? 0,
  );
  return now.getTime() - waitingSince > WORKER_STALLED_AFTER_MS;
}

/** First line only: the rest of a stored error is a traceback with server paths. */
export function summariseJobError(error: string | null): string {
  const first = (error ?? "").split("\n")[0]!.trim();
  return first ? first.slice(0, 300) : "no reason was recorded";
}

export function decideFitStatus(input: FitStatusInput): FitStatus {
  const { latestJob: job, now } = input;

  if (input.eventType !== "GRB") {
    return { state: "not_applicable", message: "Spectral fitting applies to GRBs only." };
  }

  if (job?.status === "running") {
    const startedAt = job.startedAt ?? job.requestedAt;
    if (now.getTime() - startedAt.getTime() > JOB_STUCK_AFTER_MS) {
      return {
        state: "stuck",
        message:
          `Fit job ${job.id} has been marked running for over two hours. ` +
          "The worker probably stopped during it.",
      };
    }
    return { state: "running", message: `Fit job ${job.id} is running now.` };
  }

  if (job?.status === "pending") {
    return isWorkerStalled(input.queue, now)
      ? {
          state: "worker_not_running",
          message:
            `Fit job ${job.id} is queued, but no worker is picking up jobs. ` +
            "The GRB fit worker does not appear to be running.",
        }
      : { state: "queued", message: `Fit job ${job.id} is queued and waiting for the worker.` };
  }

  if (job?.status === "failed") {
    return {
      state: "failed",
      message: `Fit job ${job.id} failed: ${summariseJobError(job.error)}`,
    };
  }

  if (input.hasFit) {
    return { state: "fitted", message: "A completed fit is available." };
  }

  if (!hasUsablePosition(input.ra, input.dec)) {
    return {
      state: "no_position",
      message:
        "No fit is possible yet: this event has no real sky position, and the " +
        "detectors are chosen by their angle to the source.",
    };
  }

  if (input.t90 == null || !(input.t90 > 0)) {
    return {
      state: "no_window",
      message:
        "No fit was started: the GCN notice gave no burst duration (T90), so " +
        "there is no time window to fit.",
    };
  }

  return { state: "not_requested", message: "No fit has been requested for this event." };
}
