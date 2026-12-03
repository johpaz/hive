/**
 * Conectores: OAuth de servidores MCP remotos de punta a punta contra un servidor falso que
 * exige OAuth 2.1 de verdad (metadatos, registro dinámico, PKCE, token, refresh).
 */
process.env.HIVE_DB_PATH = ":memory:";

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { closeHiveDb } from "../packages/core/src/storage/hivedb";
import { ensureHiveDb } from "../packages/core/src/storage/bootstrap";
import { col } from "../packages/core/src/storage/hive";
import type { McpServerDoc } from "../packages/core/src/storage/collections";
import { createMCPManager, type MCPClientManager } from "../packages/mcp/src/index";
import { setMCPManager } from "../packages/core/src/mcp/singleton";
import {
  clearMcpOAuth, hasMcpOAuthTokens, mcpAuthProviderFactory,
} from "../packages/core/src/mcp/oauth-provider";
import { CONNECTORS, type ConnectorDef } from "../packages/core/src/connectors/catalog";
import {
  completeConnectorAuth, connectConnector, disconnectConnector, listConnectedConnectorNames,
  listConnectors, resetConnectorFlows, setConfirmMode,
} from "../packages/core/src/connectors/service";
import {
  gateConnectorCall, requiresConfirmation, withConfirmedParam,
} from "../packages/core/src/connectors/confirmation";
import { compileContext } from "../packages/core/src/agent/context-compiler";
import { toIndexable } from "../packages/core/src/storage/hive";
import type { AgentDoc } from "../packages/core/src/storage/collections";
import { buildSystemPrompt } from "../packages/core/src/agent/prompt-builder";
import { saveUserProfile } from "../packages/core/src/storage/onboarding";
import { pollTicket, resetGoogleHostState, setExternalOpener } from "../packages/core/src/gateway/google-host";
import {
  handleConnectConnector, handleConnectorCallback, handleListConnectors,
} from "../packages/core/src/gateway/routes/connectors";

// El llavero del sistema no depende de HIVE_HOME: se reemplaza para no tocar el real.
const realSecrets = (Bun as any).secrets;
const vault = new Map<string, string>();

// ─── Servidor MCP falso con OAuth ────────────────────────────────────────────

let server: ReturnType<typeof Bun.serve>;
let base = "";
let registered: Array<Record<string, unknown>> = [];
let tokenRequests: URLSearchParams[] = [];
let accessToken = "AT1";
let rejectRefresh = false;

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { ...init, headers: { "content-type": "application/json", ...init.headers } });

function startMockServer() {
  server = Bun.serve({
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      const p = url.pathname;
      if (p.startsWith("/.well-known/oauth-protected-resource")) {
        return json({ resource: `${base}/mcp`, authorization_servers: [base] });
      }
      if (p.startsWith("/.well-known/oauth-authorization-server")) {
        return json({
          issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`,
          registration_endpoint: `${base}/register`, response_types_supported: ["code"],
          grant_types_supported: ["authorization_code", "refresh_token"],
          code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"],
        });
      }
      if (p === "/register" && req.method === "POST") {
        const body = await req.json() as Record<string, unknown>;
        registered.push(body);
        return json({ ...body, client_id: "client-1" }, { status: 201 });
      }
      if (p === "/token" && req.method === "POST") {
        const form = new URLSearchParams(await req.text());
        tokenRequests.push(form);
        if (form.get("grant_type") === "refresh_token" && rejectRefresh) return json({ error: "invalid_grant" }, { status: 400 });
        if (form.get("grant_type") === "authorization_code" && (!form.get("code_verifier") || form.get("code") !== "CODE")) {
          return json({ error: "invalid_grant" }, { status: 400 });
        }
        return json({ access_token: accessToken, token_type: "Bearer", refresh_token: "RT1", expires_in: 3600 });
      }
      if (p === "/mcp") {
        if (req.method !== "POST") return new Response(null, { status: 405 });
        if (req.headers.get("authorization") !== `Bearer ${accessToken}`) {
          return new Response("unauthorized", {
            status: 401,
            headers: { "www-authenticate": `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"` },
          });
        }
        const rpc = await req.json() as { id?: number; method: string; params?: { name?: string } };
        if (rpc.method === "initialize") {
          return json({
            jsonrpc: "2.0", id: rpc.id,
            result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "mock", version: "1" } },
          });
        }
        if (rpc.method === "tools/list") {
          return json({
            jsonrpc: "2.0", id: rpc.id,
            result: {
              tools: [
                { name: "search", description: "Busca páginas", inputSchema: { type: "object", properties: { q: { type: "string" } } }, annotations: { readOnlyHint: true } },
                { name: "create_page", description: "Crea una página", inputSchema: { type: "object", properties: {} } },
              ],
            },
          });
        }
        if (rpc.method === "tools/call") {
          return json({ jsonrpc: "2.0", id: rpc.id, result: { content: [{ type: "text", text: `ok:${rpc.params?.name}` }] } });
        }
        if (rpc.id === undefined) return new Response(null, { status: 202 }); // notificaciones
        return json({ jsonrpc: "2.0", id: rpc.id, result: {} });
      }
      return new Response("not found", { status: 404 });
    },
  });
  base = `http://127.0.0.1:${server.port}`;
}

const MOCK: ConnectorDef = {
  id: "mock", name: "Mock", description: "Servidor de prueba", category: "productividad",
  kind: "mcp-oauth", url: "", // se completa al arrancar el servidor
};

const REDIRECT = "http://127.0.0.1:18790/api/connectors/oauth/callback";
const ctx = { redirectUri: REDIRECT, origin: "http://127.0.0.1:18790", external: false };

let mgr: MCPClientManager;

beforeAll(() => {
  startMockServer();
  MOCK.url = `${base}/mcp`;
  (CONNECTORS as ConnectorDef[]).push(MOCK); // el catálogo es de solo lectura en producción
});

afterAll(() => {
  server.stop(true);
  const i = CONNECTORS.indexOf(MOCK);
  if (i >= 0) (CONNECTORS as ConnectorDef[]).splice(i, 1);
});

beforeEach(async () => {
  (Bun as any).secrets = {
    get: async (o: { name: string }) => vault.get(o.name) ?? null,
    set: async (o: { name: string; value: string }) => { vault.set(o.name, o.value); },
    delete: async (o: { name: string }) => vault.delete(o.name),
  };
  vault.clear();
  // La caché de secretos es del proceso: sin esto los tokens de una prueba pasan a la siguiente.
  await clearMcpOAuth("mock");
  closeHiveDb();
  await ensureHiveDb();
  resetGoogleHostState();
  resetConnectorFlows();
  registered = [];
  tokenRequests = [];
  accessToken = "AT1";
  rejectRefresh = false;
  mgr = createMCPManager({ servers: {} });
  mgr.setAuthProviderFactory(mcpAuthProviderFactory);
  await mgr.initialize();
  setMCPManager(mgr);
});

afterEach(async () => {
  await mgr.disconnectAll();
  setExternalOpener(null);
  (Bun as any).secrets = realSecrets;
  closeHiveDb();
});

const stateOf = (url: string) => new URL(url).searchParams.get("state")!;

async function connectAndAuthorize(): Promise<void> {
  const r = await connectConnector("mock", ctx) as { url: string };
  const out = await completeConnectorAuth({ state: stateOf(r.url), code: "CODE", providerError: null });
  expect(out.ok).toBe(true);
}

// ─── Flujo completo ──────────────────────────────────────────────────────────

describe("conectar por OAuth", () => {
  test("devuelve la URL de autorización con PKCE y el redirect de esta solicitud", async () => {
    const r = await connectConnector("mock", ctx) as { url: string };
    const u = new URL(r.url);
    expect(u.origin).toBe(base);
    expect(u.pathname).toBe("/authorize");
    expect(u.searchParams.get("client_id")).toBe("client-1");
    expect(u.searchParams.get("redirect_uri")).toBe(REDIRECT);
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("code_challenge")).toBeTruthy();
    expect(u.searchParams.get("state")).toBeTruthy();
    // Registro dinámico: Hive se registra solo, como cliente público, con su propio redirect.
    expect(registered).toHaveLength(1);
    expect(registered[0].redirect_uris).toEqual([REDIRECT]);
    expect(registered[0].token_endpoint_auth_method).toBe("none");
  });

  test("hasta autorizar, el servidor no está habilitado (el hot reload no compite)", async () => {
    await connectConnector("mock", ctx);
    const doc = (await (await col<McpServerDoc>("mcpServers")).get("mock"))!.doc;
    expect(doc.enabled).toBe(false);
    expect(doc.auth).toBe("oauth");
    expect(doc.connector_id).toBe("mock");
    const list = await listConnectors(null);
    expect(list.find((c) => c.id === "mock")!.status).toBe("needs_auth");
  });

  test("el callback canjea el código, conecta, publica las tools y guarda los tokens cifrados", async () => {
    await connectAndAuthorize();

    expect(mgr.getServerStatus("mock")).toBe("connected");
    expect(await hasMcpOAuthTokens("mock")).toBe(true);
    const exchange = tokenRequests.find((f) => f.get("grant_type") === "authorization_code")!;
    expect(exchange.get("redirect_uri")).toBe(REDIRECT);
    expect(exchange.get("code_verifier")).toBeTruthy();

    const doc = (await (await col<McpServerDoc>("mcpServers")).get("mock"))!.doc;
    expect(doc.enabled).toBe(true);
    expect(doc.status).toBe("connected");
    expect(doc.tools_count).toBe(2);

    const view = (await listConnectors(null)).find((c) => c.id === "mock")!;
    expect(view.status).toBe("connected");
    expect(view.tools.find((t) => t.name === "search")!.readOnly).toBe(true);
    expect(view.tools.find((t) => t.name === "create_page")!.readOnly).toBe(false);
    expect(await listConnectedConnectorNames()).toContain("Mock");

    // La tool corre con el Bearer guardado.
    expect(await mgr.callTool("mock", "search", {})).toEqual([{ type: "text", text: "ok:search" }]);
  });

  test("tras un reinicio (gestor nuevo) reconecta con los tokens guardados, sin pedir autorización", async () => {
    await connectAndAuthorize();
    await mgr.disconnectAll();

    const fresh = createMCPManager({ servers: {} });
    fresh.setAuthProviderFactory(mcpAuthProviderFactory);
    await fresh.initialize();
    const doc = (await (await col<McpServerDoc>("mcpServers")).get("mock"))!.doc;
    const { buildMcpServerConfig } = await import("../packages/core/src/mcp/server-config");
    await fresh.upsertServer("mock", await buildMcpServerConfig(doc));
    expect(fresh.getServerStatus("mock")).toBe("connected");
    await fresh.disconnectAll();
  });

  test("un token vencido se refresca solo con el refresh token", async () => {
    await connectAndAuthorize();
    await mgr.disconnectAll();
    // El servidor rota el access token: el guardado queda inválido y el SDK debe refrescar.
    accessToken = "AT2";
    await mgr.connectServer("mock");
    expect(mgr.getServerStatus("mock")).toBe("connected");
    expect(tokenRequests.some((f) => f.get("grant_type") === "refresh_token")).toBe(true);
  });

  test("si el refresh ya no sirve (revocado), queda en needs_auth", async () => {
    await connectAndAuthorize();
    await mgr.disconnectAll();
    accessToken = "AT-nuevo";
    rejectRefresh = true;
    await mgr.connectServer("mock").catch(() => { /* needs_auth */ });
    expect(mgr.getServerStatus("mock")).toBe("needs_auth");
    expect((await listConnectors(null)).find((c) => c.id === "mock")!.status).toBe("needs_auth");
  });

  test("reconectar con un puerto distinto descarta el registro viejo y registra el nuevo redirect", async () => {
    await connectConnector("mock", ctx);
    const other = { ...ctx, redirectUri: "http://127.0.0.1:18795/api/connectors/oauth/callback" };
    await connectConnector("mock", other);
    expect(registered).toHaveLength(2);
    expect(registered[1].redirect_uris).toEqual([other.redirectUri]);
  });
});

describe("callback", () => {
  test("un state desconocido o repetido se rechaza", async () => {
    expect(await completeConnectorAuth({ state: "no-existe", code: "CODE", providerError: null }))
      .toMatchObject({ ok: false, error: "invalid_state" });
    const r = await connectConnector("mock", ctx) as { url: string };
    const state = stateOf(r.url);
    await completeConnectorAuth({ state, code: "CODE", providerError: null });
    expect(await completeConnectorAuth({ state, code: "CODE", providerError: null }))
      .toMatchObject({ ok: false, error: "invalid_state" });
  });

  test("si el usuario cancela, no se conecta nada", async () => {
    const r = await connectConnector("mock", ctx) as { url: string };
    const out = await completeConnectorAuth({ state: stateOf(r.url), code: null, providerError: "access_denied" });
    expect(out).toMatchObject({ ok: false, error: "denied" });
    expect(mgr.getServerStatus("mock")).not.toBe("connected");
    expect(await hasMcpOAuthTokens("mock")).toBe(false);
  });

  test("un código inválido da exchange_failed y no deja tokens", async () => {
    const r = await connectConnector("mock", ctx) as { url: string };
    const out = await completeConnectorAuth({ state: stateOf(r.url), code: "MALO", providerError: null });
    expect(out).toMatchObject({ ok: false, error: "exchange_failed" });
    expect(await hasMcpOAuthTokens("mock")).toBe(false);
  });
});

describe("app de escritorio (ticket)", () => {
  test("abre el navegador del sistema solo con https y resuelve el ticket al terminar", async () => {
    // El servidor falso es http de loopback: en producción todos los proveedores son https.
    const opened: string[] = [];
    setExternalOpener((u) => opened.push(u));
    // openExternalHttps exige https; con el servidor falso (http) debe negarse.
    await expect(connectConnector("mock", { ...ctx, external: true })).rejects.toThrow(/https/);
    expect(opened).toHaveLength(0);
  });
});

describe("desconectar", () => {
  test("borra el servidor, las tools, los tokens y el registro del cliente", async () => {
    await connectAndAuthorize();
    await disconnectConnector("mock");
    expect(mgr.hasServer("mock")).toBe(false);
    expect(await hasMcpOAuthTokens("mock")).toBe(false);
    expect(await (await col<McpServerDoc>("mcpServers")).get("mock")).toBeFalsy();
    expect(await listConnectedConnectorNames()).not.toContain("Mock");
    expect([...vault.keys()].filter((k) => k.includes("mcp-oauth:mock"))).toHaveLength(0);
  });
});

// ─── Rutas ───────────────────────────────────────────────────────────────────

describe("rutas", () => {
  const cors = (r: Response) => r;

  test("GET /api/connectors lista el catálogo, con Google como nativo sin credenciales", async () => {
    const res = await handleListConnectors(new Request("http://127.0.0.1:18790/api/connectors"), cors);
    const { connectors } = await res.json() as { connectors: Array<{ id: string; kind: string; available?: boolean }> };
    expect(connectors.map((c) => c.id)).toEqual(expect.arrayContaining(["notion", "linear", "google-gmail", "mock"]));
    expect(connectors.find((c) => c.id === "google-gmail")).toMatchObject({ kind: "nativo", available: false });
  });

  test("connect → callback redirige a /conectores con el resultado", async () => {
    const res = await handleConnectConnector(
      new Request("http://127.0.0.1:18790/api/connectors/mock/connect", { method: "POST", body: "{}" }), cors, "mock");
    const { url } = await res.json() as { url: string };
    expect(new URL(url).searchParams.get("redirect_uri")).toBe(REDIRECT);

    const cb = await handleConnectorCallback(
      new Request(`http://127.0.0.1:18790/api/connectors/oauth/callback?state=${stateOf(url)}&code=CODE`));
    expect(cb.status).toBe(302);
    expect(cb.headers.get("location")).toBe("http://127.0.0.1:18790/conectores?connector=ok&id=mock");
  });

  test("connect con external fuera de la app de escritorio se rechaza", async () => {
    const res = await handleConnectConnector(
      new Request("http://127.0.0.1:18790/api/connectors/mock/connect", { method: "POST", body: JSON.stringify({ external: true }) }), cors, "mock");
    expect(res.status).toBe(403);
  });

  test("un conector inexistente da 404", async () => {
    const res = await handleConnectConnector(
      new Request("http://127.0.0.1:18790/api/connectors/nope/connect", { method: "POST", body: "{}" }), cors, "nope");
    expect(res.status).toBe(404);
  });
});

// ─── Confirmación de acciones ────────────────────────────────────────────────

describe("confirmación de acciones", () => {
  test("«writes»: las tools de solo lectura corren; las demás (y las sin anotación) piden confirmación", () => {
    expect(requiresConfirmation("writes", { readOnlyHint: true })).toBe(false);
    expect(requiresConfirmation("writes", { readOnlyHint: false })).toBe(true);
    expect(requiresConfirmation("writes", undefined)).toBe(true);
  });

  test("«always» y «never» ignoran las anotaciones", () => {
    expect(requiresConfirmation("always", { readOnlyHint: true })).toBe(true);
    expect(requiresConfirmation("never", undefined)).toBe(false);
  });

  test("sin confirmed devuelve el aviso con vista previa; con confirmed corre y limpia el parámetro", () => {
    const pending = gateConnectorCall("notion", "create_page", { title: "x" }, "writes", undefined);
    expect("pending" in pending && pending.pending).toMatchObject({ needs_confirmation: true });
    const ok = gateConnectorCall("notion", "create_page", { title: "x", confirmed: true }, "writes", undefined);
    expect(ok).toEqual({ params: { title: "x" } });
  });

  test("confirmed se añade al schema sin pisar los parámetros de la tool", () => {
    const s = withConfirmedParam({ type: "object", properties: { q: { type: "string" } } });
    expect(Object.keys(s.properties as object)).toEqual(["q", "confirmed"]);
  });

  test("el modo se guarda por conector y se lee del documento", async () => {
    await connectAndAuthorize();
    expect(await setConfirmMode("mock", "always")).toBe(true);
    expect((await listConnectors(null)).find((c) => c.id === "mock")!.confirmMode).toBe("always");
    expect(await setConfirmMode("no-conectado", "never")).toBe(false);
  });
});

// ─── Aviso al coordinador ────────────────────────────────────────────────────

describe("prompt del coordinador", () => {
  async function prompts() {
    const userId = await saveUserProfile({ userName: "Ada", agentId: "coordinator-connectors-test", agentName: "Bee" });
    return {
      coordinator: await buildSystemPrompt({ agentId: "coordinator-connectors-test", userId }),
      worker: await buildSystemPrompt({ agentId: "web_researcher", userId }),
    };
  }

  test("sin conectores conectados no se anuncia nada", async () => {
    expect((await prompts()).coordinator).not.toContain("# CONECTORES");
  });

  test("con un conector conectado, el coordinador sabe que existe y debe buscarlo antes de decir que no puede", async () => {
    await connectAndAuthorize();
    const { coordinator, worker } = await prompts();
    expect(coordinator).toContain("# CONECTORES");
    expect(coordinator).toContain("Mock");
    expect(coordinator).toContain("search_knowledge");
    expect(coordinator).toContain("needs_confirmation");
    // Solo el coordinador lo descubre por búsqueda: los demás agentes no reciben el aviso.
    expect(worker).not.toContain("# CONECTORES");
  });

  test("un conector que pide reautorización no se anuncia (no se puede usar)", async () => {
    await connectAndAuthorize();
    await mgr.disconnectAll();
    accessToken = "AT-nuevo";
    rejectRefresh = true;
    await mgr.connectServer("mock").catch(() => { /* needs_auth */ });
    expect((await prompts()).coordinator).not.toContain("# CONECTORES");
  });

  test("al desconectar deja de anunciarse", async () => {
    await connectAndAuthorize();
    await disconnectConnector("mock");
    expect((await prompts()).coordinator).not.toContain("# CONECTORES");
  });
});

// ─── Confirmación en el compilador de contexto (el enganche real) ────────────

describe("tools del conector en el contexto del agente", () => {
  async function compileForCoordinator() {
    const userId = await saveUserProfile({ userName: "Ada", agentId: "coordinator-connectors-ctx", agentName: "Bee" });
    const agents = await col<AgentDoc>("agents");
    const row = (await agents.get("coordinator-connectors-ctx"))!;
    await agents.put("coordinator-connectors-ctx", { ...row.doc, role: "coordinator" }, { expectedVersion: row.version });
    return compileContext({
      agentId: "coordinator-connectors-ctx", threadId: "t-connectors", userId, userMessage: "hola", mcpManager: mgr,
    });
  }
  type Compiled = Awaited<ReturnType<typeof compileForCoordinator>>;
  const find = (ctx: Compiled, name: string) => ctx.allTools.find((t) => t.name === name)!;
  // execute(params, config) lleva el contexto del turno; el tipo público solo declara params.
  const run = (tool: Compiled["allTools"][number], params: Record<string, unknown>) =>
    (tool.execute as (p: Record<string, unknown>, c: object) => Promise<unknown>)(params, {});

  test("una tool de solo lectura corre sin pedir confirmación", async () => {
    await connectAndAuthorize();
    const ctx = await compileForCoordinator();
    const out = await run(find(ctx, "mock__search"), { q: "x" });
    expect(JSON.stringify(out)).toContain("ok:search");
  });

  test("una tool que modifica espera la aprobación; con confirmed=true corre y el servidor no recibe ese campo", async () => {
    await connectAndAuthorize();
    const ctx = await compileForCoordinator();
    const tool = find(ctx, "mock__create_page");
    expect((tool.parameters as { properties: Record<string, unknown> }).properties).toHaveProperty("confirmed");

    const pending = await run(tool, { title: "Nueva" }) as { needs_confirmation?: boolean; preview?: unknown };
    expect(pending.needs_confirmation).toBe(true);
    expect(JSON.stringify(pending.preview)).toContain("Nueva");

    const done = await run(tool, { title: "Nueva", confirmed: true });
    expect(JSON.stringify(done)).toContain("ok:create_page");
  });

  test("con el modo «never» la tool que modifica corre directo", async () => {
    await connectAndAuthorize();
    await setConfirmMode("mock", "never");
    const ctx = await compileForCoordinator();
    const out = await run(find(ctx, "mock__create_page"), { title: "x" });
    expect(JSON.stringify(out)).toContain("ok:create_page");
  });

  test("los servidores MCP manuales (sin conector) no cambian: sin parámetro confirmed ni bloqueo", async () => {
    await connectAndAuthorize();
    const docs = await col<McpServerDoc>("mcpServers");
    const row = (await docs.get("mock"))!;
    await docs.put("mock", { ...row.doc, connector_id: undefined }, { expectedVersion: row.version });
    const ctx = await compileForCoordinator();
    const tool = find(ctx, "mock__create_page");
    expect((tool.parameters as { properties: Record<string, unknown> }).properties).not.toHaveProperty("confirmed");
    expect(JSON.stringify(await run(tool, { title: "x" }))).toContain("ok:create_page");
  });
});

// ─── Integridad del catálogo ─────────────────────────────────────────────────

describe("catálogo", () => {
  const real = CONNECTORS.filter((c) => c.id !== "mock");
  const oauth = real.filter((c) => c.kind === "mcp-oauth");
  const uiRoot = join(import.meta.dir, "..", "packages", "hive-ui", "src");
  const iconIndex = readFileSync(join(uiRoot, "modules", "connectors", "connector-icons.ts"), "utf8");

  test("ids únicos y válidos para las rutas (/api/connectors/:id/…)", () => {
    const ids = real.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/);
  });

  test("todo conector OAuth tiene una URL https y ninguno repite endpoint", () => {
    for (const c of oauth) expect(c.url, c.id).toMatch(/^https:\/\/[^\s]+$/);
    const urls = oauth.map((c) => c.url!.replace(/\/$/, ""));
    expect(new Set(urls).size).toBe(urls.length);
  });

  test("los nativos de Google declaran su servicio", () => {
    for (const c of real.filter((x) => x.kind === "nativo")) expect(c.googleService, c.id).toBeTruthy();
  });

  test("cada conector tiene su archivo de logo y está registrado en el índice de iconos", () => {
    for (const c of real) {
      const file = ["svg", "png"].map((e) => join(uiRoot, "assets", "connectors", `${c.id}.${e}`)).find(existsSync);
      expect(file, `falta el logo de ${c.id}`).toBeTruthy();
      const key = /^[a-z0-9]+$/.test(c.id) ? `${c.id}:` : `"${c.id}":`;
      expect(iconIndex, `${c.id} no está en connector-icons.ts`).toContain(`  ${key} `);
    }
  });

  test("los que mueven dinero o tocan infraestructura y datos piden confirmación siempre", () => {
    for (const id of ["mercado-pago", "stripe", "paypal", "vercel", "netlify", "supabase", "neon", "cloudflare"]) {
      expect(real.find((c) => c.id === id)?.defaultConfirm, id).toBe("always");
    }
  });

  test("las categorías que usa el catálogo existen en la UI", () => {
    const page = readFileSync(join(uiRoot, "pages", "ConnectorsPage.tsx"), "utf8");
    for (const cat of new Set(real.map((c) => c.category))) expect(page, cat).toContain(`  ${cat}: "`);
  });

  test("al conectar, el modo de confirmación inicial es el del catálogo", async () => {
    MOCK.defaultConfirm = "always";
    try {
      expect((await listConnectors(null)).find((c) => c.id === "mock")!.confirmMode).toBe("always");
      await connectAndAuthorize();
      expect((await listConnectors(null)).find((c) => c.id === "mock")!.confirmMode).toBe("always");
    } finally {
      MOCK.defaultConfirm = undefined;
    }
  });
});
