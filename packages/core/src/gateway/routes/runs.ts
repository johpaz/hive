/**
 * Runs API — lectura de las ejecuciones de los agentes.
 *
 * Expone `agentRuns` (una fila por invocación del loop), sus `traces` (una por
 * llamada a tool), las `tasks` delegadas y la narración del hilo. Es solo
 * lectura. Nunca se devuelve `state_json` (el checkpoint pesa hasta 1.5 MB) ni
 * `pending_tool_calls_json`.
 */

import { col } from "../../storage/hive";
import { resolveUserId } from "../../storage/onboarding";
import type {
  AgentRunDoc,
  TraceDoc,
  TaskDoc,
  NarrationEventDoc,
} from "../../storage/collections";

type Cors = (res: Response, req: Request) => Response;

const MAX_LIMIT = 200;
const DEFAULT_LIMIT = 50;

export interface RunWire {
  id: string;
  threadId: string;
  agentId: string;
  channel: string | null;
  kind: AgentRunDoc["kind"];
  status: AgentRunDoc["status"];
  iterationsUsed: number;
  maxIterations: number;
  turnsUsed: number;
  tokensUsed: number;
  maxTokens: number | null;
  goal: string | null;
  error: string | null;
  createdAt: number;
  updatedAt: number;
  finishedAt: number | null;
  /** Duración en ms; para corridas en curso, hasta ahora. */
  durationMs: number;
}

export function runToWire(doc: AgentRunDoc, now = Date.now()): RunWire {
  return {
    id: doc.id,
    threadId: doc.thread_id,
    agentId: doc.agent_id,
    channel: doc.channel,
    kind: doc.kind,
    status: doc.status,
    iterationsUsed: doc.iterations_used,
    maxIterations: doc.max_iterations,
    turnsUsed: doc.turns_used,
    tokensUsed: doc.tokens_used,
    maxTokens: doc.max_tokens,
    goal: doc.goal,
    error: doc.error,
    createdAt: doc.created_at,
    updatedAt: doc.updated_at,
    finishedAt: doc.finished_at,
    durationMs: Math.max(0, (doc.finished_at ?? now) - doc.created_at),
  };
}

async function currentUserId(): Promise<string | null> {
  return (await resolveUserId({ channel: "webchat" })) ?? null;
}

function clampLimit(raw: string | null): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, Math.floor(n));
}

/** Corridas del usuario, ya filtradas, de la más reciente a la más antigua. */
async function loadRuns(
  userId: string,
  filters: { agentId?: string | null; status?: string | null; kind?: string | null },
): Promise<AgentRunDoc[]> {
  const runs = await col<AgentRunDoc>("agentRuns");
  // Usa el índice más selectivo disponible; el resto se filtra en memoria.
  let docs: AgentRunDoc[];
  if (filters.agentId) docs = (await runs.findBy("agent_id", filters.agentId)).map((e) => e.doc);
  else if (filters.status) docs = (await runs.findBy("status", filters.status)).map((e) => e.doc);
  else if (filters.kind) docs = (await runs.findBy("kind", filters.kind)).map((e) => e.doc);
  else docs = (await runs.scan({})).map((e) => e.doc);

  return docs
    .filter((d) => d.user_id === userId)
    .filter((d) => !filters.status || d.status === filters.status)
    .filter((d) => !filters.kind || d.kind === filters.kind)
    .sort((a, b) => b.created_at - a.created_at);
}

export async function handleListRuns(req: Request, cors: Cors): Promise<Response> {
  const url = new URL(req.url);
  const userId = await currentUserId();
  if (!userId) return cors(Response.json({ runs: [], nextCursor: null }), req);

  const limit = clampLimit(url.searchParams.get("limit"));
  // Cursor = `created_at` de la última fila de la página anterior.
  const cursor = Number(url.searchParams.get("cursor"));
  const all = await loadRuns(userId, {
    agentId: url.searchParams.get("agentId"),
    status: url.searchParams.get("status"),
    kind: url.searchParams.get("kind"),
  });
  const rest = Number.isFinite(cursor) && cursor > 0 ? all.filter((d) => d.created_at < cursor) : all;
  const page = rest.slice(0, limit);
  const now = Date.now();
  return cors(
    Response.json({
      runs: page.map((d) => runToWire(d, now)),
      nextCursor: rest.length > limit ? page[page.length - 1]!.created_at : null,
    }),
    req,
  );
}

export async function handleRunStats(req: Request, cors: Cors): Promise<Response> {
  const url = new URL(req.url);
  const userId = await currentUserId();
  const empty = { total: 0, byStatus: {}, tokens: 0, avgDurationMs: 0 };
  if (!userId) return cors(Response.json(empty), req);

  const docs = await loadRuns(userId, { agentId: url.searchParams.get("agentId") });
  const byStatus: Record<string, number> = {};
  let tokens = 0;
  let durationSum = 0;
  let finished = 0;
  for (const d of docs) {
    byStatus[d.status] = (byStatus[d.status] ?? 0) + 1;
    tokens += d.tokens_used;
    if (d.finished_at) {
      durationSum += d.finished_at - d.created_at;
      finished++;
    }
  }
  return cors(
    Response.json({
      total: docs.length,
      byStatus,
      tokens,
      avgDurationMs: finished ? Math.round(durationSum / finished) : 0,
    }),
    req,
  );
}

export async function handleGetRun(req: Request, cors: Cors, runId: string): Promise<Response> {
  const userId = await currentUserId();
  const runs = await col<AgentRunDoc>("agentRuns");
  const entry = await runs.get(runId);
  // Mismo 404 para "no existe" y "no es tuyo".
  if (!userId || !entry || entry.doc.user_id !== userId) {
    return cors(Response.json({ error: "not_found" }, { status: 404 }), req);
  }
  const run = entry.doc;
  const from = run.created_at;
  const to = run.finished_at ?? Date.now();

  const traces = (await (await col<TraceDoc>("traces")).findBy("thread_id", run.thread_id))
    .map((e) => e.doc)
    .filter((t) => t.created_at >= from && t.created_at <= to + 1000)
    .sort((a, b) => a.created_at - b.created_at)
    .map((t) => ({
      id: t.id,
      agentName: t.agent_name,
      tool: t.tool_used,
      input: t.input_summary,
      output: t.output_summary,
      success: t.success,
      error: t.error_message,
      durationMs: t.duration_ms,
      tokens: t.tokens_used,
      createdAt: t.created_at,
    }));

  const tasks = (await (await col<TaskDoc>("tasks")).scan({}))
    .map((e) => e.doc)
    .filter((t) => t.run_id === run.id)
    .map((t) => ({
      id: t.id,
      name: t.name,
      status: t.status,
      progress: t.progress,
      result: t.result,
      error: t.error,
      createdAt: t.created_at,
      completedAt: t.completed_at,
    }));

  const narration = (await (await col<NarrationEventDoc>("narrationEvents")).scan({}))
    .map((e) => e.doc)
    .filter((n) => n.thread_id === run.thread_id && n.created_at >= from && n.created_at <= to + 1000)
    .sort((a, b) => a.created_at - b.created_at)
    .slice(0, 200)
    .map((n) => ({
      id: n.id,
      kind: n.kind,
      status: n.status,
      agentName: n.agent_name,
      label: n.label,
      detail: n.detail,
      createdAt: n.created_at,
    }));

  let acceptance: unknown = null;
  if (run.acceptance_json) {
    try { acceptance = JSON.parse(run.acceptance_json); } catch { /* checkpoint viejo o corrupto */ }
  }

  return cors(Response.json({ run: runToWire(run), acceptance, traces, tasks, narration }), req);
}
