import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  MinusCircle,
  XCircle,
  CircleDashed,
  Satellite,
  ExternalLink,
  Info,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";

// ─── Wire types (must match satellite-coverage.ts) ───────────────────────────

interface DetectionSource {
  type: "circular" | "catalog";
  circularId?: number;
  subject?: string;
  gcnUrl?: string | null;
  matchedKeyword?: string;
  catalogName?: string;
  catalogUrl?: string;
}

interface SatelliteCoverageRow {
  id: string;
  name: string;
  mission: string;
  band: string;
  bandLabel: string;
  energyRange: string;
  type: "space" | "ground";
  status: "detected" | "upper-limit" | "not-observed" | "no-report";
  sources: DetectionSource[];
  whyNotNote: string;
  dataUrl?: string;
}

interface BandSection {
  band: string;
  label: string;
  wavelengthRange: string;
  color: string;
  satellites: SatelliteCoverageRow[];
  detectedCount: number;
}

interface SatelliteCoverageResult {
  eventId: string;
  bands: BandSection[];
  summary: {
    total: number;
    detected: number;
    upperLimit: number;
    notObserved: number;
    noReport: number;
  };
  circularsScanned: number;
  heasarcQueried: boolean;
}

// ─── Status indicator ─────────────────────────────────────────────────────────

function StatusIcon({ status }: { status: SatelliteCoverageRow["status"] }) {
  switch (status) {
    case "detected":
      return <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />;
    case "upper-limit":
      return <MinusCircle className="w-4 h-4 text-amber-400 shrink-0" />;
    case "not-observed":
      return <XCircle className="w-4 h-4 text-zinc-500 shrink-0" />;
    default:
      return <CircleDashed className="w-4 h-4 text-zinc-600 shrink-0" />;
  }
}

function StatusBadge({ status }: { status: SatelliteCoverageRow["status"] }) {
  switch (status) {
    case "detected":
      return (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold uppercase tracking-wider border bg-emerald-500/15 text-emerald-400 border-emerald-500/30">
          DETECTED
        </span>
      );
    case "upper-limit":
      return (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold uppercase tracking-wider border bg-amber-500/15 text-amber-400 border-amber-500/30">
          UPPER LIMIT
        </span>
      );
    case "not-observed":
      return (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold uppercase tracking-wider border bg-zinc-500/15 text-zinc-400 border-zinc-500/30">
          NOT OBSERVED
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold uppercase tracking-wider border bg-zinc-800/60 text-zinc-500 border-zinc-700/40">
          NO REPORT
        </span>
      );
  }
}

// ─── Band header colour ───────────────────────────────────────────────────────

const BAND_STYLES: Record<string, { dot: string; label: string }> = {
  "gamma":      { dot: "bg-amber-400",   label: "text-amber-400"   },
  "hard-xray":  { dot: "bg-red-400",     label: "text-red-400"     },
  "soft-xray":  { dot: "bg-blue-400",    label: "text-blue-400"    },
  "uv-optical": { dot: "bg-violet-400",  label: "text-violet-400"  },
  "radio":      { dot: "bg-cyan-400",    label: "text-cyan-400"    },
  "gw":         { dot: "bg-emerald-400", label: "text-emerald-400" },
  "neutrino":   { dot: "bg-indigo-400",  label: "text-indigo-400"  },
};

function bandStyle(band: string) {
  return BAND_STYLES[band] ?? { dot: "bg-zinc-400", label: "text-zinc-400" };
}

// ─── Why-not tooltip ─────────────────────────────────────────────────────────

function WhyNot({ note }: { note: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="ml-1 inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="text-zinc-600 hover:text-zinc-400 transition-colors"
        title="Why no detection?"
        aria-label="Why no detection?"
      >
        <Info className="w-3 h-3" />
      </button>
      {open && (
        <span className="absolute z-10 mt-1 max-w-xs rounded bg-zinc-900 border border-zinc-700 px-2 py-1.5 text-[10px] text-zinc-300 shadow-lg leading-snug">
          {note}
        </span>
      )}
    </span>
  );
}

// ─── Satellite row ────────────────────────────────────────────────────────────

function SatRow({ row }: { row: SatelliteCoverageRow }) {
  const hasSource = row.sources.length > 0;
  const isPositive = row.status === "detected" || row.status === "upper-limit";

  return (
    <div
      className={`flex items-start gap-2 py-1.5 px-2 rounded transition-colors text-xs ${
        row.status === "detected"
          ? "bg-emerald-500/5 hover:bg-emerald-500/10"
          : row.status === "upper-limit"
            ? "bg-amber-500/5 hover:bg-amber-500/10"
            : "hover:bg-muted/30"
      }`}
    >
      {/* Status icon — read-only checkbox-style indicator */}
      <span className="mt-0.5">
        <StatusIcon status={row.status} />
      </span>

      {/* Body */}
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`font-medium ${row.status === "detected" ? "text-foreground" : "text-muted-foreground"}`}>
            {row.name}
          </span>
          <span className="font-mono text-[9px] text-zinc-500">{row.energyRange}</span>
          <span
            className={`text-[9px] font-mono px-1 py-0.5 rounded border ${
              row.type === "space"
                ? "border-zinc-700/50 text-zinc-500"
                : "border-zinc-700/50 text-zinc-500"
            }`}
          >
            {row.type === "space" ? "space" : "ground"}
          </span>
          <StatusBadge status={row.status} />
        </div>

        {/* Sources */}
        {hasSource && (
          <div className="flex flex-wrap gap-2 mt-1">
            {row.sources.map((src, i) =>
              src.type === "circular" && src.circularId != null ? (
                <a
                  key={i}
                  href={src.gcnUrl ?? `https://gcn.nasa.gov/circulars/${src.circularId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 text-[9px] font-mono text-primary/80 hover:text-primary transition-colors"
                  title={src.subject}
                >
                  GCN #{src.circularId}
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              ) : src.type === "catalog" && src.catalogUrl ? (
                <a
                  key={i}
                  href={src.catalogUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 text-[9px] font-mono text-sky-400/80 hover:text-sky-400 transition-colors"
                  title={src.catalogName}
                >
                  {src.catalogName}
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              ) : null
            )}
            {row.dataUrl && (
              <a
                href={row.dataUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 text-[9px] font-mono text-zinc-500 hover:text-zinc-300 transition-colors"
              >
                Archive
                <ExternalLink className="w-2.5 h-2.5" />
              </a>
            )}
          </div>
        )}

        {/* Why-not note — inline when not positive */}
        {!isPositive && (
          <p className="mt-0.5 text-[9px] text-zinc-600 leading-snug">{row.whyNotNote}</p>
        )}
      </div>
    </div>
  );
}

// ─── Band section ─────────────────────────────────────────────────────────────

function BandBlock({ section }: { section: BandSection }) {
  const [open, setOpen] = useState(section.detectedCount > 0);
  const style = bandStyle(section.band);

  return (
    <div className="border border-border/50 rounded-lg overflow-hidden">
      <button
        type="button"
        className="w-full flex items-center justify-between gap-3 px-3 py-2 bg-muted/20 hover:bg-muted/30 transition-colors text-left"
        onClick={() => setOpen((v) => !v)}
      >
        <div className="flex items-center gap-2">
          <span className={`w-2 h-2 rounded-full shrink-0 ${style.dot}`} />
          <span className={`text-xs font-semibold ${style.label}`}>{section.label}</span>
          <span className="text-[9px] font-mono text-zinc-500">{section.wavelengthRange}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {section.detectedCount > 0 && (
            <span className="text-[9px] font-mono text-emerald-400">
              {section.detectedCount} detected
            </span>
          )}
          <span className="text-[10px] font-mono text-zinc-500">{section.satellites.length}</span>
          {open ? (
            <ChevronUp className="w-3 h-3 text-zinc-500" />
          ) : (
            <ChevronDown className="w-3 h-3 text-zinc-500" />
          )}
        </div>
      </button>

      {open && (
        <div className="divide-y divide-border/30">
          {section.satellites.map((sat) => (
            <SatRow key={sat.id} row={sat} />
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Summary bar ─────────────────────────────────────────────────────────────

function SummaryBar({ summary, circularsScanned, heasarcQueried }: {
  summary: SatelliteCoverageResult["summary"];
  circularsScanned: number;
  heasarcQueried: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
      <span className="flex items-center gap-1.5">
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
        <strong className="text-emerald-400 font-mono">{summary.detected}</strong> detected
      </span>
      {summary.upperLimit > 0 && (
        <span className="flex items-center gap-1.5">
          <MinusCircle className="w-3.5 h-3.5 text-amber-400" />
          <strong className="text-amber-400 font-mono">{summary.upperLimit}</strong> upper limit
        </span>
      )}
      <span className="flex items-center gap-1.5">
        <CircleDashed className="w-3.5 h-3.5 text-zinc-600" />
        <strong className="font-mono">{summary.noReport}</strong> no report
      </span>
      <span className="text-zinc-600 text-[10px] font-mono ml-auto">
        {circularsScanned} circular{circularsScanned !== 1 ? "s" : ""} scanned
        {heasarcQueried && " · HEASARC queried"}
      </span>
    </div>
  );
}

// ─── Main panel ───────────────────────────────────────────────────────────────

export function MultiSatelliteCoveragePanel({
  eventId,
  eventType,
}: {
  eventId: string;
  eventType: string;
}) {
  const [data, setData] = useState<SatelliteCoverageResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    fetch(`/api/events/${eventId}/satellite-coverage`)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((d: SatelliteCoverageResult) => {
        if (!cancelled) {
          setData(d);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
          setLoading(false);
        }
      });
    return () => { cancelled = true; };
  }, [eventId]);

  return (
    <Card className="bg-card border-border/50 shadow-none">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-lg">
          <Satellite className="w-5 h-5 text-primary" />
          Multi-Instrument Coverage
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading && (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-10 rounded-lg" />
            ))}
          </div>
        )}

        {failed && (
          <p className="text-sm text-amber-500/80">
            Could not load satellite coverage. The instrument archive is derived from GCN
            Circulars and HEASARC catalogs; this is a display failure, not a scientific
            statement about which instruments observed this event.
          </p>
        )}

        {data && !loading && (
          <>
            <SummaryBar
              summary={data.summary}
              circularsScanned={data.circularsScanned}
              heasarcQueried={data.heasarcQueried}
            />

            <div className="space-y-2">
              {data.bands.map((section) => (
                <BandBlock key={section.band} section={section} />
              ))}
            </div>

            {/* Archive access note */}
            <div className="rounded-lg border border-zinc-800/60 bg-zinc-900/30 px-3 py-2 text-[10px] text-zinc-500 leading-relaxed">
              <strong className="text-zinc-400">Archive access without API keys:</strong>{" "}
              GCN Circulars (primary source) · HEASARC/Fermi GBM catalog (fermigtrig) ·
              HEASARC/Swift BAT GRB catalog (swiftgrb) · IPN catalog (ipn_locat).{" "}
              Konus-Wind, INTEGRAL, optical, and radio detections are sourced from published
              GCN Circulars — raw data archives require mission-specific registration.
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
