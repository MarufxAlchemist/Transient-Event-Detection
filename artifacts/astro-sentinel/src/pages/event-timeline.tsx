import { useParams, Link } from "wouter";
import { ArrowLeft } from "lucide-react";
import { EvidenceTimeline } from "@/components/EvidenceTimeline";

/**
 * EventTimelinePage — the full Evidence Timeline for one event, on its own
 * page. Reached from the single "Evidence Timeline" button on the event detail,
 * which navigates here rather than expanding inline. The panel is rendered
 * alwaysOpen, so every notice and circular is shown directly.
 */
export default function EventTimelinePage() {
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

        <EvidenceTimeline eventId={id} alwaysOpen />
      </div>
    </div>
  );
}
