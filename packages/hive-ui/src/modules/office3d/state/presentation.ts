import i18n from "@/i18n";
import type { CanvasWorkEvent, CanvasWorkPhase } from "@/stores/canvasStore";

export const PRESENTATION_QUEUE_LIMIT = 3;

const ALERT_PHASES = new Set<CanvasWorkPhase>(["failed", "aborted", "review_failed", "blocked"]);

export function presentationDuration(phase: CanvasWorkPhase): number {
  return ALERT_PHASES.has(phase) ? 4200 : phase === "completed" ? 3200 : 2800;
}

export function isAlertPhase(phase: CanvasWorkPhase): boolean {
  return ALERT_PHASES.has(phase);
}

export function enqueuePresentation(
  queue: CanvasWorkEvent[],
  event: CanvasWorkEvent,
): CanvasWorkEvent[] {
  if (queue.some((queued) => queued.eventId === event.eventId)) return queue;
  const next = isAlertPhase(event.phase) ? [event, ...queue] : [...queue, event];
  return next.slice(0, PRESENTATION_QUEUE_LIMIT);
}

export function workPhaseLabel(phase: CanvasWorkPhase): string {
  switch (phase) {
    case "delegated":
      return i18n.t("office:phases.delegated");
    case "review_passed":
      return i18n.t("office:phases.review_passed");
    case "review_failed":
      return i18n.t("office:phases.review_failed");
    case "completed":
      return i18n.t("office:phases.completed");
    case "failed":
      return i18n.t("office:phases.failed");
    case "aborted":
      return i18n.t("office:phases.aborted");
    case "blocked":
      return i18n.t("office:phases.blocked");
  }
}

export function workPhaseTone(phase: CanvasWorkPhase): "work" | "review" | "done" | "alert" {
  if (phase === "failed" || phase === "aborted" || phase === "review_failed") return "alert";
  if (phase === "completed" || phase === "review_passed") return "done";
  return "work";
}
