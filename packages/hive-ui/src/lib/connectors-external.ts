/**
 * Conexión de un conector (servidor MCP remoto con OAuth).
 *
 * - App de escritorio: el gateway abre el navegador del sistema y esta ventana consulta un
 *   ticket hasta que el callback lo resuelve (mismo patrón que Google, ver google-external.ts).
 * - Navegador: se redirige la pestaña a la página de autorización y el callback vuelve a
 *   `/conectores?connector=ok`.
 */
import { apiClient } from "@/lib/api";
import { isDesktopApp } from "@/lib/desktop";

type TicketResult =
  | { status: "pending" }
  | { status: "done"; purpose: "connect" }
  | { status: "error"; error: string };

type ConnectResponse = { connected: true } | { url: string } | { ticket: string };

const POLL_MS = 1500;
const MAX_MS = 5 * 60_000;

export class ConnectorFlowCancelled extends Error {}
export class ConnectorFlowError extends Error {
  constructor(public readonly code: string) { super(code); }
}

async function waitForTicket(ticket: string, signal: AbortSignal): Promise<void> {
  const deadline = Date.now() + MAX_MS;
  while (Date.now() < deadline) {
    if (signal.aborted) throw new ConnectorFlowCancelled();
    await new Promise((r) => setTimeout(r, POLL_MS));
    const res = await apiClient<TicketResult>(`/api/connectors/ticket?id=${encodeURIComponent(ticket)}`, {
      requireAuth: false, showError: false,
    });
    if (res.status === "done") return;
    if (res.status === "error") throw new ConnectorFlowError(res.error);
  }
  throw new ConnectorFlowError("expired");
}

/**
 * Resuelve cuando el conector quedó conectado. En el navegador no resuelve: la pestaña se
 * redirige al proveedor y la app se vuelve a cargar al volver.
 */
export async function connectConnectorFlow(id: string, signal: AbortSignal): Promise<void> {
  const external = isDesktopApp();
  const res = await apiClient<ConnectResponse>(`/api/connectors/${encodeURIComponent(id)}/connect`, {
    method: "POST", body: { external }, showError: false,
  });
  if ("connected" in res) return;
  if ("ticket" in res) {
    await waitForTicket(res.ticket, signal);
    return;
  }
  window.location.href = res.url;
  // La navegación descarta esta página; no hay nada más que esperar.
  await new Promise<void>(() => {});
}
