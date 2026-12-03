/**
 * Construye la config del gestor MCP a partir de un documento de `mcpServers`.
 *
 * Un solo lugar para el arranque, el hot reload y los conectores: si cada uno armara la suya
 * con campos distintos, el gestor vería «config cambiada» en cada pasada y reconectaría (y en
 * un servidor OAuth, perdería el `auth` al hacerlo).
 */
import type { MCPServerConfig } from "@johpaz/hive-agents-mcp";
import type { McpServerDoc } from "../storage/collections";
import { loadMcpHeaders } from "../storage/crypto";

export async function buildMcpServerConfig(server: McpServerDoc): Promise<MCPServerConfig> {
  const config: MCPServerConfig = {
    transport: server.transport as MCPServerConfig["transport"],
    command: server.command ?? undefined,
    args: server.args ? JSON.parse(server.args) : [],
    url: server.url ?? undefined,
    enabled: true,
  };
  const headers = await loadMcpHeaders(server.id || server.name);
  if (Object.keys(headers).length > 0) config.headers = headers as Record<string, string>;
  if (server.auth === "oauth") config.auth = { type: "oauth" };
  return config;
}
