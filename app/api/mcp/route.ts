import { serveAgents } from "@/app/api/mcp/server";
import { auth, MCP_RESOURCE } from "@/lib/auth";
import { getAgentContext } from "@/lib/dal";

// Tramo's MCP endpoint, for AI agents (see app/api/mcp/server.ts).
const serve = serveAgents({ auth, resource: MCP_RESOURCE, contextFor: getAgentContext });

export const GET = serve;
export const POST = serve;
export const DELETE = serve;
