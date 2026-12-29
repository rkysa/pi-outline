import type { Server } from "./account.ts";
import { authorizationHeader } from "./api-key.ts";

/** Not "outline": a server with the same name in the user's mcp.json would replace this one, and the agent could act as the user. */
export const MCP_NAME = "outline_agent";

export const mcpServer = (server: Server) => ({
  url: `${server.serverUrl}/mcp`,
  headers: { Authorization: authorizationHeader(server.apiKey) },
  description: "Outline wiki, acting as this project's own Outline account. Read the outline skill before using it.",
});
