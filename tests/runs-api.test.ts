/**
 * Tests: /api/runs — lectura de ejecuciones de agentes.
 * BD en memoria; nunca toca ~/.hive.
 */

process.env.HIVE_DB_PATH = ":memory:";

import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { closeHiveDb } from "../packages/core/src/storage/hivedb";
import { ensureHiveDb } from "../packages/core/src/storage/bootstrap";
import { col } from "../packages/core/src/storage/hive";
import type { UserDoc, AgentRunDoc, TraceDoc } from "../packages/core/src/storage/collections";
import { handleListRuns, handleGetRun, handleRunStats } from "../packages/core/src/gateway/routes/runs";

const cors = (res: Response) => res;
const get = (path: string) => new Request(`http://localhost${path}`);

function run(over: Partial<AgentRunDoc> & { id: string }): AgentRunDoc {
  return {
    thread_id: "u1/webchat/me",
    agent_id: "bee",
    user_id: "u1",
    channel: "webchat",
    kind: "chat",
    status: "completed",
    iterations_used: 2,
    max_iterations: 10,
    turns_used: 1,
    max_turns: null,
    tokens_used: 100,
    max_tokens: null,
    goal: null,
    goal_check_tool: null,
    goal_attempts: 0,
    state_json: "{\"secret\":true}",
    state_bytes: 15,
    pending_tool_calls_json: null,
    checkpointed_at: 0,
    boot_id: "b",
    lease_expires_at: 0,
    resume_policy: "resume",
    acceptance_json: null,
    epoch_json: null,
    error: null,
    created_at: 1000,
    updated_at: 1000,
    finished_at: 1500,
    ...over,
  };
}

beforeEach(async () => {
  closeHiveDb();
  await ensureHiveDb();
  await (await col<UserDoc>("users")).put("u1", {
    id: "u1", name: "U", language: "es", timezone: null, occupation: null, notes: null,
    master_key_hash: null, email: null, password_hash: null,
    preferred_cron_channel: "webchat", created_at: 1,
  });
  const runs = await col<AgentRunDoc>("agentRuns");
  await runs.put("r1", run({ id: "r1", created_at: 1000, finished_at: 1500 }));
  await runs.put("r2", run({ id: "r2", agent_id: "dev", status: "failed", error: "boom", created_at: 2000, finished_at: 2400, tokens_used: 50 }));
  await runs.put("r3", run({ id: "r3", user_id: "otro", created_at: 3000 }));
});

afterEach(() => closeHiveDb());

describe("/api/runs", () => {
  test("lista solo las del usuario, recientes primero, sin checkpoint", async () => {
    const body = await (await handleListRuns(get("/api/runs"), cors)).json() as any;
    expect(body.runs.map((r: any) => r.id)).toEqual(["r2", "r1"]);
    expect(JSON.stringify(body)).not.toContain("secret");
    expect(body.runs[0].durationMs).toBe(400);
  });

  test("filtra por agente y por estado", async () => {
    const byAgent = await (await handleListRuns(get("/api/runs?agentId=dev"), cors)).json() as any;
    expect(byAgent.runs.map((r: any) => r.id)).toEqual(["r2"]);
    const byStatus = await (await handleListRuns(get("/api/runs?status=completed"), cors)).json() as any;
    expect(byStatus.runs.map((r: any) => r.id)).toEqual(["r1"]);
  });

  test("pagina con cursor", async () => {
    const p1 = await (await handleListRuns(get("/api/runs?limit=1"), cors)).json() as any;
    expect(p1.runs.map((r: any) => r.id)).toEqual(["r2"]);
    expect(p1.nextCursor).toBe(2000);
    const p2 = await (await handleListRuns(get(`/api/runs?limit=1&cursor=${p1.nextCursor}`), cors)).json() as any;
    expect(p2.runs.map((r: any) => r.id)).toEqual(["r1"]);
    expect(p2.nextCursor).toBeNull();
  });

  test("stats agrega estados, tokens y duración media", async () => {
    const s = await (await handleRunStats(get("/api/runs/stats"), cors)).json() as any;
    expect(s.total).toBe(2);
    expect(s.byStatus).toEqual({ completed: 1, failed: 1 });
    expect(s.tokens).toBe(150);
    expect(s.avgDurationMs).toBe(450);
  });

  test("detalle incluye traces de la ventana y 404 para ajenas", async () => {
    const traces = await col<TraceDoc>("traces");
    await traces.put("t1", {
      id: "t1", thread_id: "u1/webchat/me", agent_id: "bee", agent_name: "Bee",
      tool_used: "web_search", input_summary: "q", output_summary: "ok", success: true,
      error_message: null, duration_ms: 12, tokens_used: 5, created_at: 1200,
    });
    await traces.put("t2", {
      id: "t2", thread_id: "u1/webchat/me", agent_id: "bee", agent_name: "Bee",
      tool_used: "fuera", input_summary: "", output_summary: "", success: true,
      error_message: null, duration_ms: 1, tokens_used: null, created_at: 9000,
    });
    const ok = await (await handleGetRun(get("/api/runs/r1"), cors, "r1")).json() as any;
    expect(ok.traces.map((t: any) => t.tool)).toEqual(["web_search"]);
    expect(ok.run.id).toBe("r1");

    const foreign = await handleGetRun(get("/api/runs/r3"), cors, "r3");
    expect(foreign.status).toBe(404);
    const missing = await handleGetRun(get("/api/runs/zzz"), cors, "zzz");
    expect(missing.status).toBe(404);
  });
});
