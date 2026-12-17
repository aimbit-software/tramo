import type { AgentAccess } from "@/lib/access/agent";
import type { AgentContext } from "@/lib/mcp/agent";
import type { Tool, ToolOutcome } from "@/lib/mcp/tools";
import type { TestDb } from "@/lib/testing/db";

/** An agent acting as `access`, on the test database, with the clock stopped at `now`. */
export function agentContext(db: TestDb, access: AgentAccess, now: Date): AgentContext {
  return { ...access, db: db.prisma, now: () => now };
}

/**
 * Calls a tool the way the MCP server does: its input schema first, then the
 * tool, and what it hands back as the agent reads it (dates as ISO strings).
 */
export async function runTool(
  tool: Tool<AgentContext>,
  context: AgentContext,
  input: Record<string, unknown> = {},
): Promise<ToolOutcome> {
  return JSON.parse(JSON.stringify(await tool.run(context, tool.input.parse(input) as never)));
}
