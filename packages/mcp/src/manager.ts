import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { UnauthorizedError, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import type { MCPConfig, MCPServerConfig } from "./config";
import { logger, type LogHandler } from "./logger";
import * as path from "node:path";
import { homedir } from "node:os";
import {
  createTransport,
  type TransportType,
} from "./transports/index";

/** Pistas de comportamiento que el servidor MCP declara por tool (spec 2025-03). */
export interface MCPToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
  title?: string;
}

export interface MCPTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: MCPToolAnnotations;
}

/** Crea el provider OAuth de un servidor; el host decide dónde viven los tokens. */
export type MCPAuthProviderFactory = (
  serverName: string,
  config: MCPServerConfig,
) => OAuthClientProvider | undefined;

export interface MCPResource {
  uri: string;
  name: string;
  description?: string;
  mimeType?: string;
}

export interface MCPPrompt {
  name: string;
  description?: string;
  arguments?: Array<{
    name: string;
    description?: string;
    required?: boolean;
  }>;
}

interface MCPServerState {
  name: string;
  config: MCPServerConfig;
  client: Client | null;
  transport: Transport | null;
  status: "connected" | "disconnected" | "error" | "connecting" | "needs_auth";
  tools: MCPTool[];
  resources: MCPResource[];
  prompts: MCPPrompt[];
  reconnectAttempts: number;
  lastError?: string;  // CORRECCIÓN 3 — guardar el mensaje de error
}

export class MCPClientManager {
  private servers: Map<string, MCPServerState> = new Map();
  private config: MCPConfig;
  private log = logger.child("mcp");
  private authProviderFactory?: MCPAuthProviderFactory;

  constructor(config: MCPConfig) {
    this.config = config;
  }

  /** El host inyecta cómo se construye el provider OAuth (tokens en su almacén cifrado). */
  setAuthProviderFactory(factory: MCPAuthProviderFactory | undefined): void {
    this.authProviderFactory = factory;
  }

  setLogHandler(handler: LogHandler): void {
    logger.setHandler(handler);
  }

  async initialize(options: { connect?: boolean } = {}): Promise<void> {
    const servers = this.config.servers ?? {};

    for (const [name, serverConfig] of Object.entries(servers)) {
      if (serverConfig.enabled !== false) {
        this.servers.set(name, {
          name,
          config: serverConfig as MCPServerConfig,
          client: null,
          transport: null,
          status: "disconnected",
          tools: [],
          resources: [],
          prompts: [],
          reconnectAttempts: 0,
        });
      }
    }

    this.log.info(`MCP Client initialized with ${this.servers.size} servers`);

    // Local-first lazy default: registering a server must not spawn a process
    // or open a network session. Admin/manual callers may explicitly opt in.
    if (options.connect === true) await this.connectAll();
  }

  async updateConfig(config: MCPConfig): Promise<void> {
    this.config = config;
    const newServers = this.config.servers ?? {};

    // Eliminar servers que ya no están en la config o fueron deshabilitados
    for (const name of this.servers.keys()) {
      if (!newServers[name] || newServers[name].enabled === false) {
        await this.disconnectServer(name);
        this.servers.delete(name);
      }
    }

    // Añadir o actualizar servers
    for (const [name, serverConfig] of Object.entries(newServers)) {
      if (serverConfig.enabled !== false) {
        const existing = this.servers.get(name);
        if (existing) {
          const configChanged =
            JSON.stringify(existing.config) !== JSON.stringify(serverConfig);
          if (configChanged) {
            const wasConnected = existing.status === "connected";
            await this.disconnectServer(name);
            existing.config = serverConfig as MCPServerConfig;
            if (wasConnected) {
              await this.connectServer(name).catch((err) => {
                this.log.error(
                  `Failed to reconnect ${name} after config update: ${err.message}`
                );
              });
            }
          }
        } else {
          // Server nuevo — añadir y conectar inmediatamente
          this.servers.set(name, {
            name,
            config: serverConfig as MCPServerConfig,
            client: null,
            transport: null,
            status: "disconnected",
            tools: [],
            resources: [],
            prompts: [],
            reconnectAttempts: 0,
          });
          // A server the user just added should be usable right away — only
          // servers that were already dormant (e.g. from a previous boot)
          // wait for an explicit connect or an agent's task-scoped lease.
          await this.connectServer(name).catch((err) => {
            this.log.error(`Failed to connect new server ${name}: ${err.message}`);
          });
        }
      }
    }
  }

  /** Registra o actualiza un servidor sin tocar los demás (conecta si es nuevo, ver updateConfig). */
  async upsertServer(name: string, serverConfig: MCPServerConfig): Promise<void> {
    await this.updateConfig({
      ...this.config,
      servers: { ...(this.config.servers ?? {}), [name]: serverConfig },
    });
  }

  /** Desconecta y olvida un servidor. */
  async removeServer(name: string): Promise<void> {
    const servers = { ...(this.config.servers ?? {}) };
    delete servers[name];
    await this.updateConfig({ ...this.config, servers });
  }

  hasServer(name: string): boolean {
    return this.servers.has(name);
  }

  private expandPath(p: string): string {
    if (p.startsWith("~")) {
      return path.join(homedir(), p.slice(1));
    }
    return p;
  }

  private createTransportForServer(state: MCPServerState): Transport {
    const transportType = state.config.transport as TransportType;

    switch (transportType) {
      case "stdio": {
        const command = state.config.command ?? "npx";
        const args = state.config.args ?? [];

        const env: Record<string, string> = {};
        for (const [key, value] of Object.entries(process.env)) {
          if (value !== undefined) env[key] = value;
        }
        if (state.config.env) {
          for (const [key, value] of Object.entries(state.config.env)) {
            env[key] = this.expandPath(value);
          }
        }

        return createTransport({ type: "stdio", stdio: { command, args, env } });
      }

      case "sse": {
        const url = state.config.url;
        if (!url) throw new Error("SSE transport requires 'url' config");
        return createTransport({
          type: "sse",
          sse: { url, headers: state.config.headers },
        });
      }

      case "websocket": {
        const url = state.config.url;
        if (!url) throw new Error("WebSocket transport requires 'url' config");
        return createTransport({
          type: "websocket",
          websocket: { url, headers: state.config.headers },
        });
      }

      case "http": {
        const url = state.config.url;
        if (!url) throw new Error("Streamable HTTP transport requires 'url' config");
        const authProvider =
          state.config.auth?.type === "oauth"
            ? this.authProviderFactory?.(state.name, state.config)
            : undefined;
        if (state.config.auth?.type === "oauth" && !authProvider) {
          throw new Error(`El servidor ${state.name} requiere OAuth pero no hay proveedor de autorización configurado`);
        }
        return createTransport({
          type: "http",
          http: { url, headers: state.config.headers, authProvider },
        });
      }

      default:
        throw new Error(`Unknown transport type: ${transportType}`);
    }
  }

  async connectServer(name: string): Promise<void> {
    const state = this.servers.get(name);
    if (!state) throw new Error(`MCP server not found: ${name}`);
    if (state.status === "connected") return;

    state.status = "connecting";
    state.lastError = undefined;  // limpiar error anterior
    this.log.info(`Connecting to MCP server: ${name}`);

    try {
      const transport = this.createTransportForServer(state);

      const client = new Client(
        { name: "hive", version: "0.1.0" },
        { capabilities: {} }
      );

      await client.connect(transport);

      state.client = client;
      state.transport = transport;
      state.status = "connected";
      state.reconnectAttempts = 0;

      await this.discoverCapabilities(name);

      this.log.info(`Connected to MCP server: ${name}`, {
        tools: state.tools.length,
        resources: state.resources.length,
        prompts: state.prompts.length,
      });
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        // No es un fallo: falta (o caducó) la autorización del usuario. El provider ya
        // dejó la URL de autorización lista; el host la abre y luego llama a finishAuth.
        state.status = "needs_auth";
        state.lastError = "Requiere autorización";
        state.client = null;
        state.transport = null;
        this.log.info(`MCP server ${name} requires authorization`);
        throw error;
      }
      state.status = "error";
      // CORRECCIÓN 3 — guardar el mensaje de error para mostrarlo en el dashboard
      state.lastError = (error as Error).message;
      this.log.error(`Failed to connect to MCP server ${name}: ${state.lastError}`);
      throw error;
    }
  }

  private async discoverCapabilities(name: string): Promise<void> {
    const state = this.servers.get(name);
    if (!state?.client) return;

    try {
      const toolsResult = await state.client.listTools();
      state.tools = (toolsResult.tools ?? []).map((t) => ({
        name: t.name,
        description: t.description ?? "",
        inputSchema: t.inputSchema as Record<string, unknown>,
        annotations: (t as { annotations?: MCPToolAnnotations }).annotations,
      }));
    } catch (err) {
      this.log.warn(`Failed to list tools from MCP server ${name}: ${(err as Error).message}`);
    }

    try {
      const resourcesResult = await state.client.listResources();
      state.resources = (resourcesResult.resources ?? []).map((r) => ({
        uri: r.uri,
        name: r.name,
        description: r.description,
        mimeType: r.mimeType,
      }));
    } catch (err) {
      this.log.warn(`Failed to list resources from MCP server ${name}: ${(err as Error).message}`);
    }

    try {
      const promptsResult = await state.client.listPrompts();
      state.prompts = (promptsResult.prompts ?? []).map((p) => ({
        name: p.name,
        description: p.description,
        arguments: p.arguments,
      }));
    } catch (err) {
      this.log.warn(`Failed to list prompts from MCP server ${name}: ${(err as Error).message}`);
    }
  }

  async disconnectServer(name: string): Promise<void> {
    const state = this.servers.get(name);
    if (!state) return;

    if (state.client) {
      try {
        await state.client.close();
      } catch {
        // Ignorar errores al cerrar
      }
    }

    state.client = null;
    state.transport = null;
    state.status = "disconnected";
    state.lastError = undefined;

    this.log.info(`Disconnected from MCP server: ${name}`);
  }

  async callTool(
    serverName: string,
    toolName: string,
    args: Record<string, unknown>
  ): Promise<unknown> {
    const state = this.servers.get(serverName);
    if (!state?.client) {
      throw new Error(`MCP server not connected: ${serverName}`);
    }

    this.log.debug(`Calling MCP tool: ${serverName}/${toolName}`, { args });

    try {
      const result = await state.client.callTool({ name: toolName, arguments: args });
      return result.content;
    } catch (error) {
      // The remote server dropped/expired the session (SSE/Streamable HTTP transports
      // hold sessionId client-side with no expiry signal — a server restart or timeout
      // invalidates it silently). Reconnect this one server (fresh Client + Transport,
      // re-runs the MCP initialize handshake to get a new session) and retry once.
      if (error instanceof UnauthorizedError) {
        state.status = "needs_auth";
        state.lastError = "Requiere autorización";
        throw new Error(`El conector ${serverName} necesita que vuelvas a autorizarlo desde Conectores.`);
      }
      if (!this.isSessionError(error)) throw error;

      this.log.warn(`MCP tool call ${serverName}/${toolName} failed with a stale session — reconnecting and retrying once: ${(error as Error).message}`);
      await this.reconnectServer(serverName);

      const retryState = this.servers.get(serverName);
      if (!retryState?.client) throw error;

      const result = await retryState.client.callTool({ name: toolName, arguments: args });
      return result.content;
    }
  }

  private isSessionError(error: unknown): boolean {
    const msg = (error as Error)?.message ?? String(error);
    return /session/i.test(msg) && (msg.includes("401") || /transport/i.test(msg));
  }

  private async reconnectServer(name: string): Promise<void> {
    await this.disconnectServer(name);
    await this.connectServer(name);
  }

  /**
   * Cierra el flujo OAuth: canjea el código por tokens (el provider los persiste) y
   * conecta con una transporte nuevo. Funciona con cualquier instancia de transporte
   * porque el verifier PKCE y el cliente registrado viven en el provider, no en ella.
   */
  async finishAuth(name: string, authorizationCode: string): Promise<void> {
    const state = this.servers.get(name);
    if (!state) throw new Error(`MCP server not found: ${name}`);
    if (state.config.transport !== "http" || state.config.auth?.type !== "oauth") {
      throw new Error(`El servidor ${name} no usa OAuth`);
    }
    const transport = this.createTransportForServer(state) as Transport & {
      finishAuth?: (code: string) => Promise<void>;
    };
    if (typeof transport.finishAuth !== "function") {
      throw new Error(`El transporte de ${name} no soporta OAuth`);
    }
    await transport.finishAuth(authorizationCode);
    await this.disconnectServer(name);
    await this.connectServer(name);
  }

  /** Reintenta la conexión sin forzar nada más: sirve para el botón «Reconectar». */
  async retryConnect(name: string): Promise<void> {
    await this.disconnectServer(name);
    await this.connectServer(name);
  }

  async readResource(serverName: string, uri: string): Promise<unknown> {
    const state = this.servers.get(serverName);
    if (!state?.client) {
      throw new Error(`MCP server not connected: ${serverName}`);
    }

    const result = await state.client.readResource({ uri });
    return result.contents;
  }

  getServerStatus(name: string): MCPServerState["status"] | undefined {
    return this.servers.get(name)?.status;
  }

  getServerTools(name: string): MCPTool[] {
    return this.servers.get(name)?.tools ?? [];
  }

  getServerResources(name: string): MCPResource[] {
    return this.servers.get(name)?.resources ?? [];
  }

  getAllTools(): Map<string, MCPTool[]> {
    const result = new Map<string, MCPTool[]>();
    for (const [name, state] of this.servers) {
      if (state.status === "connected") {
        result.set(name, state.tools);
      }
    }
    return result;
  }

  listServers(): Array<{
    name: string;
    status: string;
    tools: MCPTool[];
    resources: MCPResource[];
    prompts: MCPPrompt[];
    url?: string;
    error?: string;
  }> {
    return Array.from(this.servers.values()).map((s) => ({
      name: s.name,
      status: s.status,
      tools: s.tools,
      resources: s.resources,
      prompts: s.prompts,
      url: s.config.transport === "stdio" ? `${s.config.command} ${s.config.args?.join(" ")}` : s.config.url,
      error: s.lastError,
    }));
  }

  getServerDetails(
    name: string
  ):
    | {
      name: string;
      status: string;
      tools: MCPTool[];
      resources: MCPResource[];
      prompts: MCPPrompt[];
      config: MCPServerConfig;
      error?: string;
      authStatus: "none" | "connected" | "needs_auth" | "error";
    }
    | undefined {
    const s = this.servers.get(name);
    if (!s) return undefined;

    // CORRECCIÓN 4 — redactar headers con tokens antes de exponer al dashboard
    const safeConfig: MCPServerConfig = {
      ...s.config,
      headers: s.config.headers
        ? Object.fromEntries(
          Object.entries(s.config.headers).map(([k, v]) => [
            k,
            k.toLowerCase().includes("auth") ||
              k.toLowerCase().includes("token") ||
              k.toLowerCase().includes("key")
              ? `${(v as string).slice(0, 4)}••••••••`
              : v,
          ])
        )
        : undefined,
    };

    return {
      name: s.name,
      status: s.status,
      tools: s.tools,
      resources: s.resources,
      prompts: s.prompts,
      config: safeConfig,
      error: s.lastError,
      authStatus: this.authStatusOf(s),
    };
  }

  private authStatusOf(s: MCPServerState): "none" | "connected" | "needs_auth" | "error" {
    if (s.config.auth?.type !== "oauth") return "none";
    if (s.status === "needs_auth") return "needs_auth";
    if (s.status === "connected") return "connected";
    return s.status === "error" ? "error" : "needs_auth";
  }

  async connectAll(): Promise<void> {
    const promises: Promise<void>[] = [];

    for (const name of this.servers.keys()) {
      promises.push(
        this.connectServer(name).catch((error) => {
          // No relanzar — el Gateway sigue funcionando sin ese server
          this.log.error(`Failed to connect ${name}: ${error.message}`);
        })
      );
    }

    await Promise.allSettled(promises);
  }

  async reconnectAll(): Promise<void> {
    await this.disconnectAll();
    await this.connectAll();
  }

  async disconnectAll(): Promise<void> {
    const promises: Promise<void>[] = [];

    for (const name of this.servers.keys()) {
      promises.push(this.disconnectServer(name));
    }

    await Promise.allSettled(promises);
  }
}

export function createMCPManager(config: MCPConfig): MCPClientManager {
  return new MCPClientManager(config);
}
