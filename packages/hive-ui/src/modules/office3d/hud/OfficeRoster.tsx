import { useTranslation } from "react-i18next";
import { useState } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, Crown, Radio } from "lucide-react";
import type { CanvasWorkEvent, GraphNode } from "@/stores/canvasStore";
import type { DeskModel, OfficeInteraction } from "../state/useOfficeModel";
import { useOffice3DStore } from "../state/office3dStore";


function shortRole(desk: DeskModel) {
  const description = desk.agent.description?.trim();
  if (!description) return "Agente especialista";
  return description.length > 62 ? `${description.slice(0, 59)}…` : description;
}

export function OfficeRoster({
  coordinator,
  desks,
  interactions,
  workEvents,
}: {
  coordinator: GraphNode | null;
  desks: DeskModel[];
  interactions: OfficeInteraction[];
  workEvents: CanvasWorkEvent[];
}) {
  const { t } = useTranslation("office");
  const [collapsed, setCollapsed] = useState(false);
  const selectedId = useOffice3DStore((state) => state.selectedAgentId);
  const select = useOffice3DStore((state) => state.select);
  const deskById = new Map(desks.map((desk) => [desk.agent.id, desk]));
  const nameOf = (id: string) =>
    id === coordinator?.id
      ? coordinator.name
      : deskById.get(id)?.agent.name ?? id;
  const latestByTask = new Map<string, CanvasWorkEvent>();
  for (const event of workEvents) latestByTask.set(event.taskRef, event);

  return (
    <aside
      className={`office3d-roster office3d-glass ${collapsed ? "is-collapsed" : ""}`}
      aria-label={t("roster.aria")}
    >
      <div className="office3d-roster-heading">
        <div className="office3d-roster-title">
          <span className="office3d-section-kicker">{t("roster.kicker")}</span>
          <h2>{t("roster.title")}</h2>
        </div>
        <span className="office3d-roster-live" aria-label={t("roster.activeFlows", { count: interactions.length })}>
          <Radio size={15} className={interactions.length ? "is-active" : ""} />
        </span>
        <button
          type="button"
          className="office3d-roster-toggle"
          onClick={() => setCollapsed((value) => !value)}
          aria-expanded={!collapsed}
          aria-label={collapsed ? t("roster.open") : t("roster.collapse")}
          title={collapsed ? t("roster.open") : t("roster.collapse")}
        >
          {collapsed ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
        </button>
      </div>

      <div className="office3d-roster-content">
        <button
          type="button"
          className={`office3d-roster-coordinator ${selectedId === coordinator?.id ? "is-selected" : ""}`}
          onClick={() => coordinator && select(selectedId === coordinator.id ? null : coordinator.id)}
          disabled={!coordinator}
        >
          <Crown size={17} />
          <span>
            <small>{t("roster.queen")}</small>
            <strong>{coordinator?.name ?? t("roster.connecting")}</strong>
            <em>{t("roster.queenRole")}</em>
          </span>
        </button>

        <div className="office3d-flow">
          <div className="office3d-section-title">
            {t("roster.activeFlow")} <span>{interactions.length}</span>
          </div>
          {interactions.length === 0 ? (
            <p className="office3d-flow-empty">{t("roster.empty")}</p>
          ) : (
            interactions.map((interaction) => {
              const target = deskById.get(interaction.targetId);
              const latest = interaction.taskId ? latestByTask.get(interaction.taskId) : null;
              const stage =
                latest?.phase === "completed" || latest?.phase === "review_passed"
                  ? 3
                  : interaction.kind === "reviews"
                    ? 2
                    : target?.state === "thinking" || target?.state === "tool_call"
                      ? 1
                      : 0;
              const failed =
                latest?.phase === "failed" ||
                latest?.phase === "aborted" ||
                latest?.phase === "review_failed" ||
                latest?.phase === "blocked";
              return (
              <div className={`office3d-flow-item ${failed ? "is-failed" : ""}`} key={interaction.id}>
                <span>{nameOf(interaction.sourceId)}</span>
                <ArrowRight size={12} />
                <span>{nameOf(interaction.targetId)}</span>
                <strong>{interaction.kind === "reviews" ? t("roster.review") : t("roster.delegation")}</strong>
                {interaction.taskName && <small>{interaction.taskName}</small>}
                <div className="office3d-flow-steps" aria-label={t("roster.progress")}>
                  {[t("roster.stepDelegated"), t("roster.stepWorking"), t("roster.stepReviewing"), failed ? t("roster.stepAttention") : t("roster.stepDelivered")].map((label, index) => (
                    <span
                      key={label}
                      className={`${index < stage ? "is-done" : ""} ${index === stage ? "is-current" : ""}`}
                    >
                      {label}
                    </span>
                  ))}
                </div>
              </div>
              );
            })
          )}
        </div>

        <div className="office3d-agents-list">
          <div className="office3d-section-title">{t("roster.specialists")} <span>{desks.length}</span></div>
          {desks.map((desk) => (
            <button
              type="button"
              key={desk.agent.id}
              className={`office3d-agent-row ${selectedId === desk.agent.id ? "is-selected" : ""}`}
              onClick={() => select(selectedId === desk.agent.id ? null : desk.agent.id)}
              style={{ ["--agent-color" as string]: desk.color }}
            >
              <span className={`office3d-agent-status office3d-name-dot--${desk.state}`} />
              <span className="office3d-agent-copy">
                <strong>{desk.agent.name}</strong>
                <small>{desk.currentTask || shortRole(desk)}</small>
              </span>
              <em>{t(`roster.state.${desk.state}`)}</em>
            </button>
          ))}
        </div>
      </div>
    </aside>
  );
}
