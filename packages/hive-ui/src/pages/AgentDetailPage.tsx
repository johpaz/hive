import { useTranslation } from "react-i18next";
import { useParams, useNavigate } from "react-router-dom";
import { AgentDetailsEditor } from "@/modules/agent-config/details/AgentDetailsEditor";
import { AgentInternalCard } from "@/modules/agents/AgentInternalCard";
import { AgentToolsPanel } from "@/modules/agents/AgentToolsPanel";
import { useAgents } from "@/stores/useGlobalConfigStore";
import { ChevronLeft, LayoutGrid, Activity } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useEffect } from "react";
import { RunsPanel } from "@/modules/runs/RunsPanel";

export function AgentDetailPage() {
  const { t } = useTranslation("agents");
  const { t: tRuns } = useTranslation("runs");
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const agentId = id ?? "unknown";
  const { agents, fetchAgents } = useAgents();

  useEffect(() => {
    fetchAgents();
  }, [fetchAgents]);

  const agent = agents.find(a => a.id === agentId);

  return (
    <div className="min-h-screen bg-transparent pb-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 animate-fade-in">

        {/* Navigation Header */}
        <div className="flex items-center justify-between mb-8">
          <Button
            variant="ghost"
            onClick={() => navigate("/agents")}
            className="group flex items-center gap-2 text-white/40 hover:text-white hover:bg-white/5 px-4 py-2 rounded-xl transition-colors"
          >
            <ChevronLeft className="h-4 w-4 transition-transform group-hover:-translate-x-1" />
            <span className="text-sm font-bold uppercase tracking-widest">{t("detail.back")}</span>
          </Button>

          <div className="flex items-center gap-4 text-white/20">
            <div className="flex items-center gap-2">
              <LayoutGrid className="h-4 w-4" />
              <span className="text-[10px] font-bold uppercase tracking-widest">{t("detail.breadcrumb")}</span>
            </div>
            <div className="h-4 w-px bg-white/10" />
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4" />
              <span className="text-[10px] font-bold uppercase tracking-widest">{t("detail.operationalDetails")}</span>
            </div>
          </div>
        </div>

        {/* Hero Card */}
        {agent ? (
          <>
            <AgentInternalCard agent={agent} />
            <AgentToolsPanel agent={agent} />
            <div className="grid grid-cols-1 gap-8">
              <AgentDetailsEditor agentId={agentId} />
            </div>
            <section className="mt-10 space-y-4">
              <h3 className="text-xl font-bold text-white">{tRuns("title")}</h3>
              <RunsPanel agentId={agentId} />
            </section>
          </>
        ) : (
          <div className="flex flex-col items-center justify-center h-[60vh] text-center space-y-6">
            <div className="relative">
              <div className="h-24 w-24 rounded-full border-4 border-t-blue-500 border-white/5 animate-spin" />
              <Activity className="absolute inset-0 m-auto h-8 w-8 text-blue-400 animate-pulse" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-white mb-2">{t("detail.syncing")}</h3>
              <p className="text-white/40 max-w-xs mx-auto">
                {t("detail.syncingBody")}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
