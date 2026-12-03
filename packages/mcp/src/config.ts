export interface MCPConfig {
  servers?: Record<string, MCPServerConfig>;
}

export interface MCPServerConfig {
  /** "http" es Streamable HTTP, el transporte remoto estándar de MCP. "sse" es el HTTP+SSE original, de dos endpoints. */
  transport: "stdio" | "sse" | "websocket" | "http";
  enabled?: boolean;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  /**
   * "oauth": el servidor remoto exige OAuth 2.1 (descubrimiento + registro dinámico + PKCE).
   * Los tokens NO viven aquí: los guarda el `OAuthClientProvider` que el host inyecta con
   * `MCPClientManager.setAuthProviderFactory`. Solo aplica al transporte "http".
   */
  auth?: { type: "oauth" | "none" };
}
