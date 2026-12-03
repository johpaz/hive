/**
 * OAuth para servidores MCP remotos (conectores).
 *
 * El SDK de MCP ya implementa el protocolo (descubrimiento, registro dinámico de cliente,
 * PKCE, refresh y reintento ante 401); aquí solo se le dice DÓNDE guardar el estado. Todo va
 * por el almacén de secretos (llavero o colección cifrada), nunca en `headers` ni en claro.
 */
import type { OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import type { MCPAuthProviderFactory } from "@johpaz/hive-agents-mcp";
import { deleteSecret, loadSecret, storeSecret } from "../storage/crypto.ts";

const key = (serverId: string, part: "client" | "tokens" | "verifier") => `mcp-oauth:${serverId}:${part}`;

export const MCP_OAUTH_CALLBACK_PATH = "/api/connectors/oauth/callback";

/** Dirección por defecto cuando aún no hay un flujo en curso ni cliente registrado. */
export function defaultMcpRedirectUrl(): string {
  const base = process.env.HIVE_PUBLIC_URL?.replace(/\/$/, "") || `http://127.0.0.1:${process.env.HIVE_PORT ?? "18790"}`;
  return `${base}${MCP_OAUTH_CALLBACK_PATH}`;
}

/** Un flujo de autorización iniciado por el usuario desde la UI y todavía sin terminar. */
export interface PendingMcpAuth {
  state: string;
  redirectUrl: string;
  /** El SDK entrega aquí la URL de autorización del proveedor. */
  onRedirect: (url: URL) => void;
}

const pending = new Map<string, PendingMcpAuth>();

export function beginPendingAuth(serverId: string, flow: PendingMcpAuth): void {
  pending.set(serverId, flow);
}

export function endPendingAuth(serverId: string): void {
  pending.delete(serverId);
}

export class HiveMcpOAuthProvider implements OAuthClientProvider {
  constructor(
    private readonly serverId: string,
    private readonly flow?: PendingMcpAuth,
    private readonly storedRedirect?: string,
  ) {}

  get redirectUrl(): string {
    return this.flow?.redirectUrl ?? this.storedRedirect ?? defaultMcpRedirectUrl();
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: "Hive",
      redirect_uris: [this.redirectUrl],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      // Cliente público: la seguridad la da PKCE, no un secreto embebido en la app.
      token_endpoint_auth_method: "none",
    };
  }

  state(): string {
    return this.flow?.state ?? crypto.randomUUID();
  }

  async clientInformation(): Promise<OAuthClientInformationMixed | undefined> {
    return readJson<OAuthClientInformationMixed>(key(this.serverId, "client"));
  }

  async saveClientInformation(info: OAuthClientInformationMixed): Promise<void> {
    await storeSecret(key(this.serverId, "client"), JSON.stringify(info));
  }

  async tokens(): Promise<OAuthTokens | undefined> {
    return readJson<OAuthTokens>(key(this.serverId, "tokens"));
  }

  async saveTokens(tokens: OAuthTokens): Promise<void> {
    await storeSecret(key(this.serverId, "tokens"), JSON.stringify(tokens));
  }

  redirectToAuthorization(url: URL): void {
    // Sin flujo interactivo en curso (p. ej. el arranque en segundo plano) no se abre nada:
    // el servidor queda en `needs_auth` y la UI ofrece «Reconectar».
    this.flow?.onRedirect(url);
  }

  async saveCodeVerifier(verifier: string): Promise<void> {
    await storeSecret(key(this.serverId, "verifier"), verifier);
  }

  async codeVerifier(): Promise<string> {
    const v = await loadSecret(key(this.serverId, "verifier"));
    if (!v) throw new Error("No hay un flujo de autorización en curso para este conector");
    return v;
  }

  async invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery"): Promise<void> {
    if (scope === "all" || scope === "client") await deleteSecret(key(this.serverId, "client"));
    if (scope === "all" || scope === "tokens") await deleteSecret(key(this.serverId, "tokens"));
    if (scope === "all" || scope === "verifier") await deleteSecret(key(this.serverId, "verifier"));
  }
}

async function readJson<T>(name: string): Promise<T | undefined> {
  const raw = await loadSecret(name);
  if (!raw) return undefined;
  try { return JSON.parse(raw) as T; } catch { return undefined; }
}

/** Borra todo lo guardado de un conector (al desconectar o eliminar). */
export async function clearMcpOAuth(serverId: string): Promise<void> {
  pending.delete(serverId);
  await Promise.all((["client", "tokens", "verifier"] as const).map((p) => deleteSecret(key(serverId, p))));
}

export async function hasMcpOAuthTokens(serverId: string): Promise<boolean> {
  return !!(await readJson<OAuthTokens>(key(serverId, "tokens")));
}

/**
 * Si el cliente registrado antes usó otra dirección de retorno (el puerto del gateway cambia
 * entre arranques), el proveedor rechazaría el redirect: se descarta el registro para que el
 * SDK registre uno nuevo con la dirección actual. Solo se llama al iniciar un flujo.
 */
export async function resetStaleClientRegistration(serverId: string, redirectUrl: string): Promise<void> {
  const info = await readJson<OAuthClientInformationMixed & { redirect_uris?: string[] }>(key(serverId, "client"));
  if (info?.redirect_uris && !info.redirect_uris.includes(redirectUrl)) {
    await deleteSecret(key(serverId, "client"));
  }
}

/**
 * Fábrica que el gestor MCP usa para cada servidor con `auth: oauth`. Si hay un flujo
 * interactivo pendiente lo usa; si no, un provider sin redirección (refresca con lo guardado).
 */
export const mcpAuthProviderFactory: MCPAuthProviderFactory = (serverName) =>
  new HiveMcpOAuthProvider(serverName, pending.get(serverName));
