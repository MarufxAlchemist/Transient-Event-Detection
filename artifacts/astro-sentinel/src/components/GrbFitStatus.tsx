import { useEffect, useState } from "react";
import { AlertTriangle, Clock, Info, Loader2 } from "lucide-react";

/**
 * Why a GRB has, or does not have, a spectral fit. The API decides (see
 * api-server lib/grbFitStatus.ts); these components only show it.
 */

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

export interface FitStatus {
  state: FitState;
  message: string;
  hasPosition: boolean;
  workerStalled: boolean;
}

export interface GbmBurst {
  triggerName: string;
  t90: number | null;
  t90Error: number | null;
  t90Start: number | null;
  lightCurves: { id: string; label: string; url: string }[];
}

/** `data` is null until loaded; `failed` means the answer is unknown. */
interface Loaded<T> {
  data: T | null;
  failed: boolean;
}

const POLL_MS = 15_000;
const ACTIVE_STATES: FitState[] = ["queued", "running", "worker_not_running"];

export function useFitStatus(eventId: string, reload = 0): Loaded<FitStatus> {
  const [status, setStatus] = useState<Loaded<FitStatus>>({ data: null, failed: false });

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    setStatus({ data: null, failed: false });

    const load = () => {
      fetch(`/api/events/${eventId}/fit-status`)
        .then((r) => {
          if (!r.ok) throw new Error(String(r.status));
          return r.json();
        })
        .then((data: FitStatus) => {
          if (cancelled) return;
          setStatus({ data, failed: false });
          if (ACTIVE_STATES.includes(data.state)) timer = window.setTimeout(load, POLL_MS);
        })
        .catch(() => {
          if (!cancelled) setStatus({ data: null, failed: true });
        });
    };
    load();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [eventId, reload]);

  return status;
}

export function useGbmCatalog(eventId: string, enabled = true): Loaded<{ burst: GbmBurst | null }> {
  const [result, setResult] = useState<Loaded<{ burst: GbmBurst | null }>>({
    data: null,
    failed: false,
  });

  useEffect(() => {
    setResult({ data: null, failed: false });
    if (!enabled) return;
    let cancelled = false;
    fetch(`/api/events/${eventId}/gbm-catalog`)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((data: { burst: GbmBurst | null }) => {
        if (!cancelled) setResult({ data, failed: false });
      })
      .catch(() => {
        if (!cancelled) setResult({ data: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [eventId, enabled]);

  return result;
}

/** The T90 interval as a fit window, or null. T90 often starts before the trigger. */
export function catalogWindow(burst: GbmBurst | null | undefined) {
  if (burst?.t90 == null || burst.t90Start == null) return null;
  return {
    t1: Number(burst.t90Start.toFixed(3)),
    t2: Number((burst.t90Start + burst.t90).toFixed(3)),
  };
}

const PROBLEM_STATES: FitState[] = ["failed", "stuck", "worker_not_running"];

export function FitStatusNotice({ status }: { status: Loaded<FitStatus> }) {
  if (status.failed) {
    return (
      <p className="text-xs text-amber-700 dark:text-amber-400">
        The fit status could not be loaded, so why there is no fit is unknown.
      </p>
    );
  }
  if (!status.data) {
    return <p className="text-xs text-muted-foreground">Checking fit status…</p>;
  }

  const { state, message, workerStalled } = status.data;
  const problem = PROBLEM_STATES.includes(state);
  const Icon = problem ? AlertTriangle : state === "running" ? Loader2 : state === "queued" ? Clock : Info;

  return (
    <div className="space-y-1.5 text-xs">
      <p
        className={`flex items-start gap-2 ${
          problem ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"
        }`}
      >
        <Icon className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${state === "running" ? "animate-spin" : ""}`} />
        <span className="min-w-0 break-words">{message}</span>
      </p>
      {workerStalled && state !== "worker_not_running" && (
        <p className="flex items-start gap-2 text-amber-700 dark:text-amber-400">
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span>The GRB fit worker does not appear to be running, so a new fit would only wait.</span>
        </p>
      )}
    </div>
  );
}

const STATE_LABELS: Record<FitState, string> = {
  not_applicable: "NOT APPLICABLE",
  fitted: "FITTED",
  running: "RUNNING",
  stuck: "STUCK",
  queued: "QUEUED",
  worker_not_running: "WORKER NOT RUNNING",
  failed: "FAILED",
  no_position: "NO POSITION",
  no_window: "NO T90",
  not_requested: "NOT REQUESTED",
};

export function fitStateLabel(status: Loaded<FitStatus>): string {
  if (status.failed) return "UNKNOWN";
  return status.data ? STATE_LABELS[status.data.state] : "…";
}
