import React from "react";
import { AstroEventEventType } from "@workspace/api-client-react/src/generated/api.schemas";
import { Badge } from "@/components/ui/badge";

interface EventBadgeProps {
  type: AstroEventEventType;
}

export function EventBadge({ type }: EventBadgeProps) {
  // Physical-signal colours: gamma-ray = violet, X-ray = blue, radio = red,
  // neutrino = cyan (Cherenkov), gravitational wave = amber/gold. Switched on the
  // raw string so EP/NU are coloured too — the generated enum omits them, but the
  // archive carries both.
  let className = "bg-primary text-primary-foreground";
  switch (type as string) {
    case "GRB":
      className = "bg-violet-500/10 text-violet-500 border-violet-500/20";
      break;
    case "GW":
      className = "bg-amber-500/10 text-amber-500 border-amber-500/20";
      break;
    case "FRB":
      className = "bg-red-500/10 text-red-500 border-red-500/20";
      break;
    case "EP":
      className = "bg-blue-500/10 text-blue-500 border-blue-500/20";
      break;
    case "NU":
      className = "bg-cyan-500/10 text-cyan-500 border-cyan-500/20";
      break;
  }

  return (
    <Badge variant="outline" className={`font-mono font-bold tracking-wider ${className}`}>
      {type}
    </Badge>
  );
}
