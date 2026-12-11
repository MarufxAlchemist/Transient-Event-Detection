import { useParams, Link } from "wouter";
import { ArrowLeft } from "lucide-react";
import { MultiSatelliteCoveragePanel } from "@/components/MultiSatelliteCoveragePanel";

/**
 * EventCoveragePage — the full Multi-Instrument Coverage table for one event,
 * on its own page. Reached from the single "Multi-Instrument Coverage" button
 * on the event detail, which navigates here rather than rendering inline.
 */
export default function EventCoveragePage() {
  const { id } = useParams<{ id: string }>();

  return (
    <div className="h-full overflow-y-auto">
      <div className="container max-w-screen-lg mx-auto p-4 space-y-4">
        <Link
          href={`/events/${id}`}
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to event
        </Link>

        <MultiSatelliteCoveragePanel eventId={id} />
      </div>
    </div>
  );
}
