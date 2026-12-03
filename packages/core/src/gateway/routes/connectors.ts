/**
 * Rutas de Conectores: catálogo, conexión por OAuth a servidores MCP remotos y desconexión.
 * Google (Gmail/Calendar/Drive) aparece en el catálogo como «nativo» y se conecta con sus
 * propias rutas (`/api/google/*`); aquí solo se refleja su estado.
 */
import { col } from "../../storage/hive";
import type { UserDoc } from "../../storage/collections";
import { isGoogleConfigured, getGoogleConfig } from "../../google/config.ts";
import { servicesCovered } from "../../google/scopes.ts";
import { MCP_OAUTH_CALLBACK_PATH } from "../../mcp/oauth-provider.ts";
import {
  ConnectorError, completeConnectorAuth, connectConnector, disconnectConnector,
  listConnectors, setConfirmMode, type ConfirmMode, type GoogleConnections,
} from "../../connectors/service.ts";
import {
  isDesktopGatewayRequest, pollTicket, resolveRedirectUri, resolveReturnOrigin,
} from "../google-host.ts";
import { logger } from "../../utils/logger.ts";

const log = logger.child("connectors-routes");

type Cors = (res: Response, req: Request) => Response;

async function googleConnections(): Promise<GoogleConnections> {
  if (!isGoogleConfigured()) return null;
  const user = (await (await col<UserDoc>("users")).scan({ limit: 1 }))[0];
  const tokens = user ? await getGoogleConfig().tokenStore.get(user.id) : null;
  return new Set(tokens ? servicesCovered(tokens.scopes) : []);
}

const ERROR_TEXT: Record<string, string> = {
  denied: "Cancelaste la autorización.",
  invalid_state: "La solicitud caducó. Vuelve a intentarlo desde Hive.",
  exchange_failed: "El servicio rechazó la autorización. Vuelve a intentarlo desde Hive.",
};

/** Página final en el navegador del sistema: la app de escritorio ya se entera por el ticket. */
function closingPage(ok: boolean, error?: string): Response {
  const title = ok ? "Listo, ya puedes volver a Hive" : "No se pudo completar";
  const detail = ok ? "Puedes cerrar esta pestaña." : ERROR_TEXT[error ?? ""] ?? "Vuelve a intentarlo desde Hive.";
  const html = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hive</title>
<body style="font-family:system-ui,sans-serif;background:#0b0b0f;color:#eee;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0">
<main style="text-align:center;padding:2rem"><div style="font-size:3rem">${ok ? "🐝" : "⚠️"}</div><h1 style="font-size:1.25rem">${title}</h1><p style="color:#aaa">${detail}</p></main></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

function fail(req: Request, cors: Cors, err: unknown): Response {
  if (err instanceof ConnectorError) return cors(Response.json({ error: err.message }, { status: err.status }), req);
  log.error(`Conectores: ${(err as Error).message}`);
  return cors(Response.json({ error: "No se pudo completar la operación." }, { status: 500 }), req);
}

/** GET /api/connectors — catálogo con el estado de cada conector. */
export async function handleListConnectors(req: Request, cors: Cors): Promise<Response> {
  try {
    return cors(Response.json({ connectors: await listConnectors(await googleConnections()) }), req);
  } catch (err) { return fail(req, cors, err); }
}

/** POST /api/connectors/:id/connect — body: { external?: boolean } → { url } | { ticket } | { connected } */
export async function handleConnectConnector(req: Request, cors: Cors, id: string): Promise<Response> {
  try {
    const body = await req.json().catch(() => ({})) as { external?: boolean };
    const external = body.external === true;
    if (external && !isDesktopGatewayRequest(req)) {
      return cors(Response.json({ error: "Solo disponible en la app de escritorio." }, { status: 403 }), req);
    }
    const result = await connectConnector(id, {
      redirectUri: resolveRedirectUri(req, MCP_OAUTH_CALLBACK_PATH),
      origin: resolveReturnOrigin(req),
      external,
    });
    return cors(Response.json(result), req);
  } catch (err) { return fail(req, cors, err); }
}

/** GET /api/connectors/ticket?id=… — pública (el ticket es un secreto de 256 bits). */
export async function handleConnectorTicket(req: Request, cors: Cors): Promise<Response> {
  return cors(Response.json(pollTicket(new URL(req.url).searchParams.get("id"))), req);
}

/** GET /api/connectors/oauth/callback — pública (la llama el proveedor). */
export async function handleConnectorCallback(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const outcome = await completeConnectorAuth({
    state: url.searchParams.get("state"),
    code: url.searchParams.get("code"),
    providerError: url.searchParams.get("error"),
  });
  if (!("error" in outcome)) {
    if (outcome.ticket) return closingPage(true);
    return Response.redirect(`${outcome.origin}/conectores?connector=ok&id=${encodeURIComponent(outcome.connectorId)}`, 302);
  }
  if (outcome.ticket) return closingPage(false, outcome.error);
  const origin = outcome.origin ?? resolveReturnOrigin(req);
  return Response.redirect(`${origin}/conectores?connector_error=${outcome.error}`, 302);
}

/** POST /api/connectors/:id/disconnect */
export async function handleDisconnectConnector(req: Request, cors: Cors, id: string): Promise<Response> {
  try {
    await disconnectConnector(id);
    return cors(Response.json({ ok: true }), req);
  } catch (err) { return fail(req, cors, err); }
}

/** PUT /api/connectors/:id/confirm — body: { mode: "always" | "writes" | "never" } */
export async function handleSetConnectorConfirm(req: Request, cors: Cors, id: string): Promise<Response> {
  try {
    const body = await req.json().catch(() => ({})) as { mode?: string };
    if (body.mode !== "always" && body.mode !== "writes" && body.mode !== "never") {
      return cors(Response.json({ error: "Modo de confirmación inválido." }, { status: 400 }), req);
    }
    const ok = await setConfirmMode(id, body.mode as ConfirmMode);
    if (!ok) return cors(Response.json({ error: "El conector no está conectado." }, { status: 404 }), req);
    return cors(Response.json({ ok: true }), req);
  } catch (err) { return fail(req, cors, err); }
}
