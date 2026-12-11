import { useTranslation } from "react-i18next";
import { useEffect } from "react";
import { useParams } from "react-router-dom";
import { EthicsTemplateGallery } from "@/modules/agent-config/ethics/EthicsTemplateGallery";
import { ToolManager } from "@/modules/agent-config/tools/ToolManager";
import { MCPServerList } from "@/modules/agent-config/mcp/MCPServerList";
import { UserProfileEditor } from "@/modules/agent-config/user/UserProfileEditor";
import { SkillsTab } from "@/modules/agent-config/skills/SkillsTab";
import { NotesPanel } from "@/components/NotesPanel";
import { CronJobsPanel } from "@/components/CronJobsPanel";
import { PantallaAudioCard } from "@/components/PantallaAudioCard";
import { useSkills, useTools, useMCPServers } from "@/hooks/useProviders";
import { splitPanelTitle } from "./settingsTitle";

export type PanelId = "etica" | "herramientas" | "mcp" | "skills" | "perfil" | "notas" | "cron-jobs" | "pantalla";

function PanelContent({ panel }: { panel: PanelId }) {
  switch (panel) {
    case "etica":
      return (
        <div className="p-4">
          <EthicsTemplateGallery />
        </div>
      );
    case "herramientas":
      return (
        <div className="p-4">
          <ToolManager />
        </div>
      );
    case "mcp":
      return (
        <div className="p-4">
          <MCPServerList />
        </div>
      );
    case "skills":
      return (
        <div className="p-4">
          <SkillsTab />
        </div>
      );
    case "perfil":
      return (
        <div className="p-4">
          <UserProfileEditor />
        </div>
      );
    case "notas":
      return (
        <div className="p-4">
          <NotesPanel />
        </div>
      );
    case "cron-jobs":
      return (
        <div className="p-4">
          <CronJobsPanel />
        </div>
      );
    case "pantalla":
      return (
        <div className="p-4">
          <PantallaAudioCard />
        </div>
      );
  default:
      return null;
  }
}

// Esta lista decide si la URL es válida: un panel que falte acá cae en
// "herramientas" y el ítem del menú parece no hacer nada.
export const VALID_PANELS: PanelId[] = ["etica", "herramientas", "mcp", "skills", "perfil", "notas", "cron-jobs", "pantalla"];

export function SettingsPage({ forcePanel }: { forcePanel?: PanelId }) {
  const { t } = useTranslation("settings");
  const { panel } = useParams<{ panel: string }>();
  const { fetchSkills } = useSkills();
  const { fetchTools } = useTools();
  const { fetchMCPServers } = useMCPServers();

  useEffect(() => {
    fetchSkills();
    fetchTools();
    fetchMCPServers();
  }, [fetchSkills, fetchTools, fetchMCPServers]);

  const requestedPanel = panel === "seguridad" ? "perfil" : panel;
  const activePanel: PanelId = forcePanel || (VALID_PANELS.includes(requestedPanel as PanelId)
    ? (requestedPanel as PanelId)
    : "herramientas");

  const eyebrow = t(`panels.${activePanel}.eyebrow`);
  const title = t(`panels.${activePanel}.title`);
  const subtitle = t(`panels.${activePanel}.subtitle`);
  const titleParts = splitPanelTitle(title);

  return (
    <div className="hive-page-container w-full min-w-0">
      <div className="hive-page-header">
        <div className="relative z-10">
          <div className="hive-page-header__eyebrow">
            <div className="hive-page-header__dot" />
            <span className="hive-page-header__label">{eyebrow}</span>
          </div>
          <h2 className="hive-title-page">
            {titleParts.lead}
            {titleParts.accent && <> <span className="hive-title-page__accent">{titleParts.accent}</span></>}
          </h2>
          <p className="hive-subtitle">{subtitle}</p>
        </div>
      </div>

      <div className="animate-fade-in min-w-0">
        <PanelContent panel={activePanel} />
      </div>
    </div>
  );
}
