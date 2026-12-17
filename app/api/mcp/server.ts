import "server-only";

import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "@modelcontextprotocol/server";

import { memberTools } from "@/features/members/agent-tools";
import { metricsTools } from "@/features/metrics/agent-tools";
import { projectTools } from "@/features/projects/agent-tools";
import { entryTools } from "@/features/time/entry-tools";
import { paidTools } from "@/features/time/paid-tools";
import { timerTools } from "@/features/time/timer-tools";
import { workspaceTools } from "@/features/workspace/agent-tools";
import type { AgentContext } from "@/lib/mcp/agent";
import { createToolServer, refuse } from "@/lib/mcp/tools";

// Tramo's MCP server: every feature's agent tools, served as one. Features
// can't import each other, so they meet here, next to the route that serves them.

export const AGENT_TOOLS = [
  ...timerTools,
  ...entryTools,
  ...paidTools,
  ...metricsTools,
  ...projectTools,
  ...memberTools,
  ...workspaceTools,
];

const INSTRUCTIONS = `Tramo tracks the time people spend on their work, block by block. You act as the person who connected you, with exactly their access: what they can see and change in the app, you can, and nothing else.

Call whoami first. It says who they are, today's date on their clock, the projects they can log time on, the team tasks, and the timer if one is open.

Tracking:
- When the person starts working on something, ask them before you start the timer, saying the project, the team task (if any) and the description you'll use. Only after they say yes, call start_timer with confirmedByUser: true.
- When the work ends, ask them before you stop the timer, telling them how long it ran. Only after they say yes, call stop_timer with confirmedByUser: true.
- Never start or stop a timer on your own, and never set confirmedByUser without their answer in this conversation.
- Work done without the timer goes in with log_time. Shared work, like a meeting or support, goes under a team task (list_team_tasks, create_team_task); the description holds the detail.

Questions about hours and payments: list_entries (by person, project, team task, days, text, and paid or unpaid), get_paid_summary and get_metrics.

Days are YYYY-MM-DD and times HH:mm, both on the person's clock; durations come back in minutes. Ask before deleting a block, rejecting a member or marking a range as paid. Tools that start with "Admins only" work for workspace admins alone.`;

const NO_ACCESS = refuse(
  "noAccess",
  "This person isn't an active member of a Tramo workspace yet. They have to sign in to the app and be approved by an admin.",
);

/** The server for one request, acting as whoever `context` resolves to. */
export function createAgentServer(context: () => Promise<AgentContext | null>) {
  return createToolServer({
    name: "tramo",
    version: "1.0.0",
    instructions: INSTRUCTIONS,
    tools: AGENT_TOOLS,
    context,
    noAccess: NO_ACCESS,
  });
}

type Auth = Parameters<typeof requireMcpAuth>[0];

/**
 * The MCP endpoint (app/api/mcp/route.ts): a request without a valid access
 * token for `resource` gets a 401 that points its client to the OAuth flow
 * (lib/agent-oauth.ts); with one, the agent acts as the person the token names.
 */
export function serveAgents({
  auth,
  resource,
  contextFor,
}: {
  auth: Auth;
  resource: string;
  contextFor: (userId: string) => Promise<AgentContext | null>;
}) {
  const handler = createMcpHandler(({ authInfo }) =>
    createAgentServer(async () => {
      const userId = authInfo?.extra?.userId;
      return typeof userId === "string" ? contextFor(userId) : null;
    }),
  );

  return requireMcpAuth(
    auth,
    (request, claims) =>
      handler.fetch(request, {
        authInfo: {
          token: request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "",
          clientId: typeof claims.azp === "string" ? claims.azp : "",
          scopes: typeof claims.scope === "string" ? claims.scope.split(" ") : [],
          expiresAt: claims.exp,
          extra: { userId: claims.sub },
        },
      }),
    { resource },
  );
}
