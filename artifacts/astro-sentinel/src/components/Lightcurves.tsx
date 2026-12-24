import { useState, useEffect } from "react";
import type { AstroEvent } from "@workspace/api-client-react";
import { ExternalLink } from "lucide-react";
import { useGbmCatalog } from "./GrbFitStatus";

interface Props { event: AstroEvent; }

/**
 * TODO: move to @workspace/api-client-react once /events/:id/colibri/afterglow
 * is added to the OpenAPI spec and the client is regenerated. Defined locally
 * for now rather than importing across the workspace boundary from the
 * api-server, which the frontend does not depend on.
 */
interface ColibriAfterglow {
  available: boolean;
  figureUrl: string | null;
  eventName: string | null;
  observationCount: number;
}

/**
 * The Fermi GBM team's own light curves for this trigger, served by HEASARC.
 * With no matching trigger the panel says so; no curve is ever drawn here.
 */
function PromptLightcurve({ event }: Props) {
  const isGrb = event.eventType === "GRB";
  const catalog = useGbmCatalog(String(event.id), isGrb);
  const [selected, setSelected] = useState("medres34");
  const [missing, setMissing] = useState<string[]>([]);

  const burst = catalog.data?.burst ?? null;
  const curve = burst?.lightCurves.find((c) => c.id === selected) ?? null;

  let reason: string | null = null;
  if (!isGrb) {
    reason = `No light curve source is connected for ${event.eventType} events.`;
  } else if (catalog.failed) {
    reason = "The Fermi GBM catalog could not be reached, so whether a light curve exists is unknown.";
  } else if (catalog.data && !burst) {
    reason =
      "No Fermi GBM trigger matches this event's time. GBM may not have seen it, or it is not in the catalog yet.";
  } else if (curve && missing.includes(curve.url)) {
    reason = "HEASARC has no image for this energy band yet.";
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider">
        Prompt emission · Fermi GBM
      </div>

      {burst && (
        <div className="flex flex-wrap gap-1">
          {burst.lightCurves.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelected(c.id)}
              className={`px-2 py-0.5 text-[10px] font-mono rounded border transition-all ${
                selected === c.id
                  ? "bg-primary/20 border-primary/60 text-primary"
                  : "bg-card border-border text-muted-foreground hover:border-muted-foreground hover:text-foreground"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}

      {isGrb && !catalog.data && !catalog.failed && (
        <div className="h-40 w-full rounded bg-muted/30 animate-pulse" />
      )}

      {reason && <div className="text-[11px] text-muted-foreground">{reason}</div>}

      {burst && curve && !reason && (
        <div>
          <img
            key={curve.url}
            src={curve.url}
            alt={`Fermi GBM light curve of ${event.eventId}, ${curve.label}`}
            className="w-full rounded bg-white object-contain"
            onError={() => setMissing((m) => [...m, curve.url])}
          />
          <a
            href={curve.url.slice(0, curve.url.lastIndexOf("/") + 1)}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-flex items-center gap-1 text-[10px] text-muted-foreground hover:text-primary transition-colors no-underline"
          >
            HEASARC · {burst.triggerName}
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      )}
    </div>
  );
}

export function Lightcurves({ event }: Props) {
  const [colibri, setColibri] = useState<ColibriAfterglow | null>(null);
  const [colibriLoading, setColibriLoading] = useState(true);
  const [colibriError, setColibriError] = useState(false);

  // Our own API is addressed by the database id; the api-server translates it
  // to the event name before querying Astro-COLIBRI.
  useEffect(() => {
    const controller = new AbortController();

    setColibriLoading(true);
    setColibriError(false);
    setColibri(null);

    fetch(`/api/events/${event.id}/colibri/afterglow`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as ColibriAfterglow;
      })
      .then((data) => {
        setColibri(data);
        setColibriLoading(false);
      })
      .catch((err: Error) => {
        // An aborted request is a tab switch, not a failure — the component is
        // unmounting and must not set state.
        if (err.name === "AbortError") return;
        setColibriError(true);
        setColibriLoading(false);
      });

    return () => controller.abort();
  }, [event.id]);

  return (
    <div className="flex flex-col h-full p-3 gap-4 overflow-y-auto scrollbar-thin">
      {/* ── Optical afterglow context (Astro-COLIBRI) ───────────────────── */}
      <div>
        <div className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider mb-1.5">
          Optical afterglow context · Astro-COLIBRI
        </div>

        {colibriLoading && (
          <div className="h-40 w-full rounded bg-muted/30 animate-pulse" />
        )}

        {!colibriLoading && colibriError && (
          <div className="text-[11px] text-muted-foreground">
            Unknown: Astro-COLIBRI refused the request or did not answer.
          </div>
        )}

        {!colibriLoading && !colibriError && colibri?.available && colibri.figureUrl && (
          <div>
            <img
              src={colibri.figureUrl}
              alt={`Optical afterglow context for ${event.eventId}`}
              className="w-full rounded object-contain max-h-56"
            />
            <a
              href={`https://astro-colibri.science/sources/${encodeURIComponent(event.eventId)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex items-center gap-1 text-[10px] text-muted-foreground hover:text-primary transition-colors no-underline"
            >
              Astro-COLIBRI
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}

        {!colibriLoading && !colibriError && colibri && !colibri.available && (
          <div className="text-[11px] text-muted-foreground">
            No optical afterglow data in Astro-COLIBRI for this event
          </div>
        )}
      </div>

      <PromptLightcurve key={event.id} event={event} />
    </div>
  );
}
