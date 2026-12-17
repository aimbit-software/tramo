import type { z } from "zod";

import type { PrismaClient } from "@/generated/prisma/client";
import type { AgentAccess } from "@/lib/access/agent";
import { refuse, toolFor, type ToolDefinition } from "@/lib/mcp/tools";

/**
 * What every agent tool runs with: who the agent acts as (see lib/access/agent.ts),
 * the database, and the server's clock. Times always come from here, never from
 * the agent, so nobody can backdate a timer through a tool.
 */
export type AgentContext = AgentAccess & {
  db: PrismaClient;
  now: () => Date;
};

export const agentTool = toolFor<AgentContext>();

/** A tool only an admin's agent may run: anyone else's gets a refusal, and the tool never runs. */
export const adminTool = <Input extends z.ZodObject>(definition: ToolDefinition<AgentContext, Input>) =>
  agentTool({
    ...definition,
    description: `Admins only. ${definition.description}`,
    run: (context, input) =>
      context.isAdmin
        ? definition.run(context, input)
        : Promise.resolve(refuse("adminOnly", "Only an admin of the workspace can do this.")),
  });
