import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { apiClient } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatDuration, type RunDetailData } from "./types";

export function RunDetail({ runId, active }: { runId: string; active: boolean }) {
  const { t } = useTranslation("runs");
  const [data, setData] = useState<RunDetailData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      apiClient<RunDetailData>(`/api/runs/${runId}`, { showError: false })
        .then((d) => { if (!cancelled) { setData(d); setFailed(false); } })
        .catch(() => { if (!cancelled) setFailed(true); });
    load();
    // Una corrida en curso sigue sumando tools: se refresca hasta que termina.
    const timer = active ? setInterval(load, 4000) : null;
    return () => { cancelled = true; if (timer) clearInterval(timer); };
  }, [runId, active]);

  if (failed) return <p className="p-4 text-sm text-red-400">{t("detail.loadError")}</p>;
  if (!data) return <p className="p-4 text-sm text-muted-foreground">{t("loading")}</p>;

  const { run, traces, tasks, narration, acceptance } = data;
  return (
    <div className="space-y-5 p-4 text-sm">
      {run.goal && (
        <section>
          <h4 className="mb-1 font-semibold">{t("detail.goal")}</h4>
          <p className="text-muted-foreground">{run.goal}</p>
        </section>
      )}
      {run.error && (
        <section>
          <h4 className="mb-1 font-semibold text-red-400">{t("detail.error")}</h4>
          <pre className="whitespace-pre-wrap rounded-md bg-red-500/10 p-2 text-xs text-red-300">{run.error}</pre>
        </section>
      )}
      {acceptance && acceptance.length > 0 && (
        <section>
          <h4 className="mb-1 font-semibold">{t("detail.acceptance")}</h4>
          <ul className="list-disc pl-5 text-muted-foreground">
            {acceptance.map((c) => <li key={c.id}>{c.description}</li>)}
          </ul>
        </section>
      )}
      <section>
        <h4 className="mb-2 font-semibold">{t("detail.tools", { count: traces.length })}</h4>
        {traces.length === 0 ? (
          <p className="text-muted-foreground">{t("detail.noTools")}</p>
        ) : (
          <ol className="space-y-2">
            {traces.map((tr) => (
              <li key={tr.id} className="rounded-md border border-white/10 p-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs">{tr.tool ?? "—"}</span>
                  <Badge variant="outline" className={cn("text-[10px]", tr.success ? "text-emerald-400" : "text-red-400")}>
                    {tr.success ? t("detail.ok") : t("detail.failed")}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    {tr.agentName}
                    {tr.durationMs != null && ` · ${formatDuration(tr.durationMs)}`}
                    {tr.tokens != null && ` · ${tr.tokens} tok`}
                  </span>
                </div>
                {tr.input && <p className="mt-1 break-words text-xs text-muted-foreground">→ {tr.input}</p>}
                {(tr.error || tr.output) && (
                  <p className={cn("break-words text-xs", tr.error ? "text-red-300" : "text-muted-foreground")}>
                    ← {tr.error ?? tr.output}
                  </p>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
      {tasks.length > 0 && (
        <section>
          <h4 className="mb-2 font-semibold">{t("detail.tasks")}</h4>
          <ul className="space-y-1">
            {tasks.map((k) => (
              <li key={k.id} className="flex items-center gap-2">
                <Badge variant="outline" className="text-[10px]">{k.status}</Badge>
                <span>{k.name}</span>
                {k.error && <span className="text-xs text-red-300">{k.error}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {narration.length > 0 && (
        <section>
          <h4 className="mb-2 font-semibold">{t("detail.timeline")}</h4>
          <ul className="space-y-1 text-xs text-muted-foreground">
            {narration.map((n) => (
              <li key={n.id}>
                {new Date(n.createdAt).toLocaleTimeString()} · {n.agentName} · {n.label}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
