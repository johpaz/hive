/**
 * Lógica de los conectores: conectar un servidor MCP remoto por OAuth, completar el callback,
 * listar el estado y desconectar. Las rutas HTTP (`gateway/routes/connectors.ts`) solo adaptan
 * Request/Response a estas funciones.
 */
import { col, updateDoc } from "../storage/hive";
import type { McpServerDoc } from "../storage/collections";
import { getMCPManager } from "../mcp/singleton";
import { buildMcpServerConfig } from "../mcp/server-config";
import { clearMCPToolsFromDB, syncMCPToolsToDB, syncMCPToolsToIndex } from "../mcp/tool-sync";
import {
  beginPendingAuth, clearMcpOAuth, endPendingAuth, hasMcpOAuthTokens, resetStaleClientRegistration,
} from "../mcp/oauth-provider";
import { createTicket, openExternalHttps, resolveTicket } from "../gateway/google-host";
import { logger } from "../utils/logger";
import { CONNECTORS, getConnector, mcpServerIdFor, type ConnectorDef } from "./catalog";

const log = logger.child("connectors");

export type ConfirmMode = "always" | "writes" | "never";
export const DEFAULT_CONFIRM_MODE: ConfirmMode = "writes";

export type ConnectorStatus = "disconnected" | "connected" | "needs_auth" | "error";

export interface ConnectorToolInfo {
  name: string;
  description: string;
  /** true si el servidor declara que la tool solo lee. */
  readOnly: boolean;
}

export interface ConnectorView {
  id: string;
  name: string;
  description: string;
  category: string;
  kind: ConnectorDef["kind"];
  status: ConnectorStatus;
  error?: string;
  toolsCount: number;
  tools: ConnectorToolInfo[];
  confirmMode: ConfirmMode;
  homepage?: string;
  /** Solo nativos: el servicio de Google que representa. */
  googleService?: string;
  /** Solo nativos: false si el servidor no tiene credenciales de Google. */
  available?: boolean;
}

/** Qué servicios de Google hay conectados (`null` = Google no está configurado en este servidor). */
export type GoogleConnections = Set<string> | null;

// ─── Estado efímero del flujo OAuth ──────────────────────────────────────────

interface FlowState {
  serverId: string;
  origin: string;
  ticket?: string;
  expiresAt: number;
}

const FLOW_TTL_MS = 10 * 60_000;
const flows = new Map<string, FlowState>();

function sweepFlows(now = Date.now()) {
  for (const [k, v] of flows) if (v.expiresAt <= now) flows.delete(k);
}

/** Solo para tests. */
export function resetConnectorFlows(): void {
  flows.clear();
}

// ─── Listado ─────────────────────────────────────────────────────────────────

async function getDoc(serverId: string): Promise<McpServerDoc | undefined> {
  return (await (await col<McpServerDoc>("mcpServers")).get(serverId))?.doc;
}

async function viewOf(def: ConnectorDef, google: GoogleConnections): Promise<ConnectorView> {
  const base = {
    id: def.id, name: def.name, description: def.description, category: def.category,
    kind: def.kind, homepage: def.homepage,
  };

  if (def.kind === "nativo") {
    const available = google !== null;
    const connected = !!def.googleService && !!google?.has(def.googleService);
    return {
      ...base, status: connected ? "connected" : "disconnected", toolsCount: 0, tools: [],
      confirmMode: DEFAULT_CONFIRM_MODE, googleService: def.googleService, available,
    };
  }

  const serverId = mcpServerIdFor(def.id);
  const doc = await getDoc(serverId);
  // Sin conectar, la tarjeta ya muestra el modo con el que se conectaría.
  if (!doc) return { ...base, status: "disconnected", toolsCount: 0, tools: [], confirmMode: def.defaultConfirm ?? DEFAULT_CONFIRM_MODE };

  const mgr = getMCPManager();
  const details = mgr?.getServerDetails(serverId);
  const live = details?.status;
  let status: ConnectorStatus;
  if (live === "connected") status = "connected";
  else if (live === "needs_auth") status = "needs_auth";
  else if (live === "error") status = "error";
  // Registrado pero sin sesión abierta (lazy o libre por inactividad): si hay tokens, sigue conectado.
  else status = doc.enabled && (await hasMcpOAuthTokens(serverId)) ? "connected" : "disconnected";

  const tools = (details?.tools ?? []).map((t) => ({
    name: t.name,
    description: t.description,
    readOnly: t.annotations?.readOnlyHint === true,
  }));
  return {
    ...base, status, error: status === "error" ? details?.error : undefined,
    toolsCount: tools.length || doc.tools_count, tools,
    confirmMode: doc.confirm_mode ?? DEFAULT_CONFIRM_MODE,
  };
}

export async function listConnectors(google: GoogleConnections): Promise<ConnectorView[]> {
  return Promise.all(CONNECTORS.map((c) => viewOf(c, google)));
}

/** Nombres de los conectores MCP conectados: es lo que el coordinador necesita saber que existe. */
export async function listConnectedConnectorNames(): Promise<string[]> {
  const docs = (await (await col<McpServerDoc>("mcpServers")).scan({})).map((e) => e.doc);
  const names: string[] = [];
  for (const d of docs) {
    if (!d.connector_id || !d.enabled) continue;
    const live = getMCPManager()?.getServerStatus(d.id);
    if (live === "needs_auth" || live === "error") continue;
    const def = getConnector(d.connector_id);
    if (def) names.push(def.name);
  }
  return names;
}

/** Modo de confirmación del conector al que pertenece un servidor MCP (undefined si no es un conector). */
export async function confirmModeForServer(serverId: string): Promise<ConfirmMode | undefined> {
  const doc = await getDoc(serverId);
  if (!doc?.connector_id) return undefined;
  return doc.confirm_mode ?? DEFAULT_CONFIRM_MODE;
}

export async function setConfirmMode(connectorId: string, mode: ConfirmMode): Promise<boolean> {
  const serverId = mcpServerIdFor(connectorId);
  if (!(await getDoc(serverId))) return false;
  await updateDoc<McpServerDoc>("mcpServers", serverId, { confirm_mode: mode });
  return true;
}

// ─── Conectar ────────────────────────────────────────────────────────────────

export interface ConnectContext {
  /** Dirección de retorno de ESTA solicitud (el puerto del gateway cambia entre arranques). */
  redirectUri: string;
  /** Origen al que vuelve el navegador al terminar (flujo web). */
  origin: string;
  /** App de escritorio: abrir el navegador del sistema y devolver un ticket para consultar. */
  external: boolean;
}

export type ConnectResult =
  | { connected: true }
  | { url: string }
  | { ticket: string };

export class ConnectorError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

async function ensureDoc(def: ConnectorDef): Promise<McpServerDoc> {
  const serverId = mcpServerIdFor(def.id);
  const existing = await getDoc(serverId);
  if (existing) return existing;
  const doc: McpServerDoc = {
    id: serverId, name: def.id, transport: "http", command: null, args: null, url: def.url ?? null,
    // Apagado hasta terminar la autorización: el hot reload conecta todo lo que ve habilitado
    // y competiría con este flujo.
    enabled: false, active: false, builtin: false, status: "needs_auth", tools_count: 0,
    auth: "oauth", connector_id: def.id, confirm_mode: def.defaultConfirm ?? DEFAULT_CONFIRM_MODE,
  };
  await (await col<McpServerDoc>("mcpServers")).put(serverId, doc);
  return doc;
}

/** Sincroniza las tools del servidor conectado al catálogo y al índice de búsqueda del agente. */
async function publishTools(serverId: string): Promise<number> {
  const mgr = getMCPManager();
  const doc = await getDoc(serverId);
  if (!mgr || !doc) return 0;
  const tools = mgr.getServerTools(serverId);
  await syncMCPToolsToDB(serverId, doc.name, tools);
  await syncMCPToolsToIndex();
  return tools.length;
}

async function markConnected(serverId: string): Promise<void> {
  const count = await publishTools(serverId);
  await updateDoc<McpServerDoc>("mcpServers", serverId, { enabled: true, status: "connected", tools_count: count });
}

export async function connectConnector(connectorId: string, ctx: ConnectContext): Promise<ConnectResult> {
  const def = getConnector(connectorId);
  if (!def || def.kind !== "mcp-oauth" || !def.url) throw new ConnectorError("Conector no encontrado", 404);
  const mgr = getMCPManager();
  if (!mgr) throw new ConnectorError("El gestor MCP no está disponible todavía", 503);

  const serverId = mcpServerIdFor(def.id);
  const doc = await ensureDoc(def);
  await resetStaleClientRegistration(serverId, ctx.redirectUri);

  const state = crypto.randomUUID();
  let authUrl: URL | undefined;
  beginPendingAuth(serverId, { state, redirectUrl: ctx.redirectUri, onRedirect: (u) => { authUrl = u; } });

  try {
    const config = await buildMcpServerConfig(doc);
    const existed = mgr.hasServer(serverId);
    // Un servidor nuevo se conecta dentro de upsertServer; si pide autorización, lo registra
    // como `needs_auth` y el SDK nos entrega la URL por onRedirect.
    await mgr.upsertServer(serverId, config);
    if (existed && mgr.getServerStatus(serverId) !== "connected") {
      await mgr.retryConnect(serverId).catch(() => { /* needs_auth u otro: se evalúa abajo */ });
    }

    if (mgr.getServerStatus(serverId) === "connected") {
      endPendingAuth(serverId);
      await markConnected(serverId);
      return { connected: true };
    }
    if (!authUrl) {
      endPendingAuth(serverId);
      const reason = mgr.getServerDetails(serverId)?.error ?? "el servidor no respondió";
      throw new ConnectorError(`No se pudo iniciar la autorización de ${def.name}: ${reason}`, 502);
    }
  } catch (err) {
    endPendingAuth(serverId);
    throw err;
  }

  sweepFlows();
  const ticket = ctx.external ? createTicket() : undefined;
  flows.set(state, { serverId, origin: ctx.origin, ticket, expiresAt: Date.now() + FLOW_TTL_MS });

  const url = authUrl!.toString();
  if (ctx.external) {
    if (!openExternalHttps(url)) {
      flows.delete(state);
      endPendingAuth(serverId);
      throw new ConnectorError("La dirección de autorización no es segura (se exige https).", 502);
    }
    return { ticket: ticket! };
  }
  return { url };
}

// ─── Callback ────────────────────────────────────────────────────────────────

export type CallbackOutcome =
  | { ok: true; serverId: string; origin: string; ticket?: string; connectorId: string }
  | { ok: false; error: "invalid_state" | "denied" | "exchange_failed"; origin?: string; ticket?: string; connectorId?: string };

export async function completeConnectorAuth(params: {
  state: string | null; code: string | null; providerError: string | null;
}): Promise<CallbackOutcome> {
  sweepFlows();
  const flow = params.state ? flows.get(params.state) : undefined;
  if (params.state) flows.delete(params.state);
  if (!flow || flow.expiresAt <= Date.now()) return { ok: false, error: "invalid_state" };

  const connectorId = (await getDoc(flow.serverId))?.connector_id ?? flow.serverId;
  const fail = (error: "denied" | "exchange_failed"): CallbackOutcome => {
    endPendingAuth(flow.serverId);
    if (flow.ticket) resolveTicket(flow.ticket, { status: "error", error });
    return { ok: false, error, origin: flow.origin, ticket: flow.ticket, connectorId };
  };

  if (params.providerError || !params.code) return fail("denied");
  const mgr = getMCPManager();
  if (!mgr) return fail("exchange_failed");

  try {
    await mgr.finishAuth(flow.serverId, params.code);
    await markConnected(flow.serverId);
  } catch (err) {
    log.warn(`Autorización de ${connectorId} falló: ${(err as Error).message}`);
    return fail("exchange_failed");
  }
  endPendingAuth(flow.serverId);
  if (flow.ticket) resolveTicket(flow.ticket, { status: "done", purpose: "connect" });
  return { ok: true, serverId: flow.serverId, origin: flow.origin, ticket: flow.ticket, connectorId };
}

// ─── Desconectar y reconectar ────────────────────────────────────────────────

export async function disconnectConnector(connectorId: string): Promise<void> {
  const def = getConnector(connectorId);
  if (!def || def.kind !== "mcp-oauth") throw new ConnectorError("Conector no encontrado", 404);
  const serverId = mcpServerIdFor(def.id);
  const mgr = getMCPManager();
  await mgr?.removeServer(serverId).catch((err) => log.warn(`removeServer ${serverId}: ${(err as Error).message}`));
  await clearMCPToolsFromDB(serverId);
  await clearMcpOAuth(serverId);
  await (await col<McpServerDoc>("mcpServers")).delete(serverId);
}
