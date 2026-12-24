import { useEffect, useState } from "react";
import { Link } from "wouter";
import type { AstroEvent } from "@workspace/api-client-react";
import { FitStatusNotice, useFitStatus } from "./GrbFitStatus";

/**
 * SpectralFit — the Science panel's "Spectral Fit" tab.
 *
 * A short view of the newest stored fit, or the reason there is none. The full
 * result and the form to request a fit are in SpectralFitPanel on the event page.
 *
 * This tab once showed invented parameters for every GRB. Every number here comes
 * from core.grb_spectral_fits, and nothing stands in for a missing one.
 */

interface Props { event: AstroEvent; }

interface Fit {
  id: string;
  model: string;
  t1: number | null;
  t2: number | null;
  alpha: number;
  alphaLow: number;
  alphaHigh: number;
  beta: number | null;
  betaLow: number | null;
  betaHigh: number | null;
  epBest: number;
  epLow: number;
  epHigh: number;
  epConstrained: boolean | null;
}

function Row({ label, value, low, high, digits, unit = "" }: {
  label: string;
  value: number;
  low: number | null;
  high: number | null;
  digits: number;
  unit?: string;
}) {
  return (
    <div className="flex justify-between gap-3 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono">
        {value.toFixed(digits)}
        {low != null && high != null && (
          <span className="text-muted-foreground">
            {" "}+{high.toFixed(digits)} / −{low.toFixed(digits)}
          </span>
        )}
        {unit && ` ${unit}`}
      </span>
    </div>
  );
}

export function SpectralFit({ event }: Props) {
  const eventId = String(event.id);
  const status = useFitStatus(eventId);
  const state = status.data?.state;
  const [fits, setFits] = useState<Fit[] | null>(null);
  const [failed, setFailed] = useState(false);

  // `state` is a dependency so a fit that finishes while this is open appears.
  useEffect(() => {
    let cancelled = false;
    setFits(null);
    setFailed(false);
    fetch(`/api/events/${eventId}/spectral-fits`)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((d: Fit[]) => {
        if (!cancelled) setFits(d);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [eventId, state]);

  const fit = fits?.[0];

  return (
    <div className="flex flex-col h-full overflow-y-auto scrollbar-thin p-3 gap-3">
      {failed && (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          The spectral fits could not be loaded, so whether any exist is unknown.
        </p>
      )}

      {fit && (
        <div className="space-y-1.5">
          <div className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider">
            {fit.model}
            {fit.t1 != null && fit.t2 != null && ` · ${fit.t1} to ${fit.t2} s`} · 1σ errors
          </div>
          <Row label="Ep" value={fit.epBest} low={fit.epLow} high={fit.epHigh} digits={1} unit="keV" />
          <Row label="α" value={fit.alpha} low={fit.alphaLow} high={fit.alphaHigh} digits={2} />
          {fit.beta != null && (
            <Row label="β" value={fit.beta} low={fit.betaLow} high={fit.betaHigh} digits={2} />
          )}
          {fit.epConstrained === false && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              Ep is not constrained by this fit: it reflects the prior, not a measurement.
            </p>
          )}
        </div>
      )}

      {!(fit && state === "fitted") && <FitStatusNotice status={status} />}

      {state === "fitted" && fits?.length === 0 && (
        <p className="text-xs text-muted-foreground">
          This event has a time-resolved fit only. It is on the event page.
        </p>
      )}

      <Link href={`/events/${eventId}`} className="text-xs text-primary hover:underline">
        {fit ? "Open the full fit" : "Open the event page to request a fit"}
      </Link>
    </div>
  );
}
