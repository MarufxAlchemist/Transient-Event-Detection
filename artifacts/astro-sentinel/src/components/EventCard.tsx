import { Link } from "wouter";
import { AstroEvent } from "@workspace/api-client-react/src/generated/api.schemas";
import { formatMicrosecondDate, formatLatency, formatMeasured } from "@/lib/formatters";
import { EventTypeIcon } from "@/components/EventTypeIcon";

interface EventCardProps {
  event: AstroEvent;
  animate?: boolean;
}

// Physical-signal colours: gamma-ray = violet, X-ray = blue, radio = red,
// neutrino = cyan (Cherenkov), gravitational wave = amber/gold.
function typeColor(type: string) {
  switch (type) {
    case "GRB": return { bg: "bg-violet-500/10", border: "border-violet-500/40", text: "text-violet-300", badge: "bg-violet-500/15 text-violet-300 border-violet-500/30", dot: "bg-violet-400" };
    case "GW":  return { bg: "bg-amber-500/10", border: "border-amber-500/40", text: "text-amber-300", badge: "bg-amber-500/15 text-amber-300 border-amber-500/30", dot: "bg-amber-400" };
    case "FRB": return { bg: "bg-red-500/10", border: "border-red-500/40", text: "text-red-300", badge: "bg-red-500/15 text-red-300 border-red-500/30", dot: "bg-red-400" };
    case "NU":  return { bg: "bg-cyan-500/10", border: "border-cyan-500/40", text: "text-cyan-300", badge: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30", dot: "bg-cyan-400" };
    case "EP":  return { bg: "bg-blue-500/10", border: "border-blue-500/40", text: "text-blue-300", badge: "bg-blue-500/15 text-blue-300 border-blue-500/30", dot: "bg-blue-400" };
    default:    return { bg: "bg-slate-500/10", border: "border-slate-500/40", text: "text-slate-300", badge: "bg-slate-500/15 text-slate-300 border-slate-500/30", dot: "bg-slate-400" };
  }
}

export function EventCard({ event, animate = false }: EventCardProps) {
  const c = typeColor(event.eventType);
  const time = formatMicrosecondDate(event.detectionTime).slice(11, 19);

  return (
    <Link href={`/events/${event.id}`}>
      <div
        className={`group p-3 rounded-lg border bg-card hover:bg-accent/30 cursor-pointer transition-all hover:border-border ${c.border} ${
          animate ? "animate-in fade-in slide-in-from-top-2 duration-400" : ""
        }`}
      >
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5">
            <EventTypeIcon type={event.eventType} className={`w-4 h-4 ${c.text} shrink-0`} />
            <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${c.badge}`}>
              {event.eventType}
            </span>
          </div>
          <span className="text-[10px] text-muted-foreground font-mono">{event.observatory}</span>
        </div>
        <div className="font-mono text-xs font-bold text-foreground group-hover:text-primary transition-colors truncate mb-1.5">
          {event.eventId}
        </div>
        <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10px] font-mono text-muted-foreground">
          <div><span className="text-foreground/60">RA </span>{formatMeasured(event.ra, 1, "°")}</div>
          <div><span className="text-foreground/60">Dec </span>{formatMeasured(event.dec, 1, "°")}</div>
          <div><span className="text-foreground/60">SNR </span>{formatMeasured(event.snr, 1, "σ")}</div>
          <div><span className="text-foreground/60">T </span>{time} UTC</div>
        </div>
      </div>
    </Link>
  );
}
