import { describe, it, expect } from "vitest";

import {
  decideFitStatus,
  isWorkerStalled,
  summariseJobError,
  type FitJobSummary,
  type FitStatusInput,
  type QueueSnapshot,
} from "./grbFitStatus";

const now = new Date("2026-12-24T12:00:00Z");
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

const idle: QueueSnapshot = { oldestPendingAt: null, runningSince: null, lastActivityAt: null };

const job = (over: Partial<FitJobSummary>): FitJobSummary => ({
  id: "7",
  status: "pending",
  model: "cpl",
  mode: "tintegrated",
  requestedAt: ago(1),
  startedAt: null,
  finishedAt: null,
  error: null,
  ...over,
});

const status = (over: Partial<FitStatusInput>) =>
  decideFitStatus({
    eventType: "GRB",
    ra: 191.7,
    dec: 40.2,
    t90: 15.36,
    hasFit: false,
    latestJob: null,
    queue: idle,
    now,
    ...over,
  });

describe("decideFitStatus", () => {
  it("reports a missing position, including the (0, 0) placeholder", () => {
    expect(status({ ra: null }).state).toBe("no_position");
    expect(status({ ra: 0, dec: 0 }).state).toBe("no_position");
  });

  it("reports a missing T90 as the reason, not as a failure", () => {
    expect(status({ t90: null }).state).toBe("no_window");
    expect(status({ t90: 0 }).state).toBe("no_window");
  });

  it("reports the position before T90, since no window would help without one", () => {
    expect(status({ ra: 0, dec: 0, t90: null }).state).toBe("no_position");
  });

  it("says when nothing stands in the way and nobody has asked", () => {
    expect(status({}).state).toBe("not_requested");
  });

  it("distinguishes a queued job from one no worker is taking", () => {
    const fresh = { ...idle, oldestPendingAt: ago(1) };
    const old = { ...idle, oldestPendingAt: ago(10) };
    expect(status({ latestJob: job({}), queue: fresh }).state).toBe("queued");
    expect(status({ latestJob: job({}), queue: old }).state).toBe("worker_not_running");
  });

  it("distinguishes a running job from an abandoned one", () => {
    const running = (minutes: number) =>
      status({ latestJob: job({ status: "running", startedAt: ago(minutes) }) }).state;
    expect(running(10)).toBe("running");
    expect(running(180)).toBe("stuck");
  });

  it("gives the reason for a failure without the traceback", () => {
    const s = status({
      latestJob: job({ status: "failed", error: "ValueError: bad\nTraceback\n  /app/x.py" }),
    });
    expect(s.state).toBe("failed");
    expect(s.message).toContain("ValueError: bad");
    expect(s.message).not.toContain("/app/x.py");
  });

  it("reports the newest job even when an older fit exists", () => {
    expect(status({ hasFit: true }).state).toBe("fitted");
    expect(status({ hasFit: true, latestJob: job({ status: "succeeded" }) }).state).toBe("fitted");
    expect(status({ hasFit: true, latestJob: job({ status: "failed" }) }).state).toBe("failed");
  });

  it("does not apply to other event types", () => {
    expect(status({ eventType: "FRB" }).state).toBe("not_applicable");
  });
});

describe("isWorkerStalled", () => {
  it("claims nothing when the queue is empty", () => {
    expect(isWorkerStalled(idle, now)).toBe(false);
  });

  it("does not blame the worker for work waiting behind a running fit", () => {
    expect(
      isWorkerStalled({ oldestPendingAt: ago(30), runningSince: ago(20), lastActivityAt: ago(20) }, now),
    ).toBe(false);
  });

  it("allows for the moment between two jobs", () => {
    expect(
      isWorkerStalled({ oldestPendingAt: ago(30), runningSince: null, lastActivityAt: ago(0.1) }, now),
    ).toBe(false);
  });

  it("is not hidden by a job abandoned hours ago", () => {
    expect(
      isWorkerStalled({ oldestPendingAt: ago(30), runningSince: ago(600), lastActivityAt: ago(600) }, now),
    ).toBe(true);
  });
});

describe("summariseJobError", () => {
  it("never returns an empty reason", () => {
    expect(summariseJobError(null)).toBe("no reason was recorded");
    expect(summariseJobError("")).toBe("no reason was recorded");
  });
});
