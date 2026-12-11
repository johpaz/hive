import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { RefreshCw } from "lucide-react";
import { apiClient } from "@/lib/api";
import { useAgents } from "@/stores/useGlobalConfigStore";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { RunDetail } from "./RunDetail";
import { formatDuration, type RunStats, type RunSummary } from "./types";

const STATUSES = ["running", "completed", "failed", "interrupted", "aborted"] as const;
const KINDS = ["chat", "worker", "goal", "cron", "project"] as const;

const STATUS_STYLE: Record<string, string> = {
  running: "bg-blue-500/10 text-blue-400 border-blue-500/20",
  completed: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  failed: "bg-red-500/10 text-red-400 border-red-500/20",
  interrupted: "bg-yellow-500/10 text-yellow-400 border-yellow-500/20",
  aborted: "bg-slate-500/10 text-slate-400 border-slate-500/20",
};

/** Lista de ejecuciones con filtros y detalle. Con `agentId` queda fijo a ese agente. */
export function RunsPanel({ agentId }: { agentId?: string }) {
  const { t } = useTranslation("runs");
  const { agents, fetchAgents } = useAgents();
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [stats, setStats] = useState<RunStats | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [agent, setAgent] = useState(agentId ?? "");
  const [status, setStatus] = useState("");
  const [kind, setKind] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const agentName = useCallback(
    (id: string) => agents.find((a) => a.id === id)?.name ?? id,
    [agents],
  );

  const query = useCallback(
    (extra?: Record<string, string>) => {
      const p = new URLSearchParams({ limit: "30", ...extra });
      if (agent) p.set("agentId", agent);
      if (status) p.set("status", status);
      if (kind) p.set("kind", kind);
      return p.toString();
    },
    [agent, status, kind],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, st] = await Promise.all([
        apiClient<{ runs: RunSummary[]; nextCursor: number | null }>(`/api/runs?${query()}`, { showError: false }),
        apiClient<RunStats>(`/api/runs/stats${agent ? `?agentId=${encodeURIComponent(agent)}` : ""}`, { showError: false }),
      ]);
      setRuns(list.runs);
      setCursor(list.nextCursor);
      setStats(st);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [query, agent]);

  const loadMore = async () => {
    if (cursor == null) return;
    const list = await apiClient<{ runs: RunSummary[]; nextCursor: number | null }>(
      `/api/runs?${query({ cursor: String(cursor) })}`,
      { showError: false },
    );
    setRuns((prev) => [...prev, ...list.runs]);
    setCursor(list.nextCursor);
  };

  useEffect(() => { fetchAgents(); }, [fetchAgents]);
  useEffect(() => { void load(); }, [load]);

  // Refresco automático mientras haya corridas en curso.
  const hasRunning = runs.some((r) => r.status === "running");
  useEffect(() => {
    if (!hasRunning) return;
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [hasRunning, load]);

  const select =
    "h-9 rounded-md border border-white/10 bg-background px-2 text-sm text-foreground [color-scheme:dark] [&>option]:bg-background [&>option]:text-foreground";

  return (
    <div className="space-y-4">
      {stats && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label={t("stats.total")} value={String(stats.total)} />
          <Stat label={t("stats.completed")} value={String(stats.byStatus.completed ?? 0)} />
          <Stat label={t("stats.failed")} value={String(stats.byStatus.failed ?? 0)} />
          <Stat label={t("stats.avgDuration")} value={stats.avgDurationMs ? formatDuration(stats.avgDurationMs) : "—"} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {!agentId && (
          <select className={select} value={agent} onChange={(e) => setAgent(e.target.value)} aria-label={t("filters.agent")}>
            <option value="">{t("filters.allAgents")}</option>
            {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        )}
        <select className={select} value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t("filters.status")}>
          <option value="">{t("filters.allStatuses")}</option>
          {STATUSES.map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
        </select>
        <select className={select} value={kind} onChange={(e) => setKind(e.target.value)} aria-label={t("filters.kind")}>
          <option value="">{t("filters.allKinds")}</option>
          {KINDS.map((k) => <option key={k} value={k}>{t(`kind.${k}`)}</option>)}
        </select>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={cn("mr-2 h-4 w-4", loading && "animate-spin")} />
          {t("refresh")}
        </Button>
      </div>

      {error && <p className="text-sm text-red-400">{t("loadError")}</p>}
      {!error && !loading && runs.length === 0 && <p className="text-sm text-muted-foreground">{t("empty")}</p>}

      <div className="space-y-2">
        {runs.map((r) => {
          const open = openId === r.id;
          return (
            <Card key={r.id}>
              <button
                type="button"
                className="w-full text-left"
                aria-expanded={open}
                onClick={() => setOpenId(open ? null : r.id)}
              >
                <CardContent className="flex flex-wrap items-center gap-3 p-3">
                  <Badge variant="outline" className={cn("text-[10px]", STATUS_STYLE[r.status])}>{t(`status.${r.status}`)}</Badge>
                  <span className="font-medium">{agentName(r.agentId)}</span>
                  <span className="text-xs text-muted-foreground">{t(`kind.${r.kind}`)}</span>
                  <span className="ml-auto flex gap-4 text-xs text-muted-foreground">
                    <span>{new Date(r.createdAt).toLocaleString()}</span>
                    <span>{formatDuration(r.durationMs)}</span>
                    <span>{r.tokensUsed} tok</span>
                    <span>{r.iterationsUsed}/{r.maxIterations} it</span>
                  </span>
                </CardContent>
              </button>
              {open && <RunDetail runId={r.id} active={r.status === "running"} />}
            </Card>
          );
        })}
      </div>

      {cursor != null && (
        <Button variant="outline" size="sm" onClick={() => void loadMore()}>{t("loadMore")}</Button>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="p-3">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="text-xl font-semibold">{value}</div>
      </CardContent>
    </Card>
  );
}
