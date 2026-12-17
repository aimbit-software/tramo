import { createMcpHandler } from "@modelcontextprotocol/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { AGENT_TOOLS, createAgentServer } from "@/app/api/mcp/server";
import { loadAgentAccess } from "@/lib/access/agent";
import { createTestDb, createUser, type TestDb } from "@/lib/testing/db";

let db: TestDb;
let userId: string;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.reset();
  userId = (await createUser(db, "ana@test.dev", "Ana")).id;
  await db.prisma.workspace.create({
    data: { name: "Studio", members: { create: { userId, role: "MEMBER", status: "ACTIVE" } } },
  });
});

/** One JSON-RPC request to Tramo's MCP server, as `userId`'s agent. */
async function ask(asUser: string, method: string, params?: Record<string, unknown>) {
  const handler = createMcpHandler(() =>
    createAgentServer(async () => {
      const access = await loadAgentAccess(db.prisma, asUser);
      return access && { ...access, db: db.prisma, now: () => new Date("2026-12-17T15:00:00Z") };
    }),
  );
  const response = await handler.fetch(
    new Request("http://localhost/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
  );
  const text = await response.text();
  const json = text.startsWith("{") ? text : text.split("\n").find((line) => line.startsWith("data: "))!.slice(6);
  return JSON.parse(json).result;
}

describe("Tramo's MCP server", () => {
  it("offers every tool, each under its own name", async () => {
    const { tools } = await ask(userId, "tools/list");
    const names = tools.map((tool: { name: string }) => tool.name);

    expect(names).toHaveLength(AGENT_TOOLS.length);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(
      expect.arrayContaining([
        "whoami",
        "start_timer",
        "stop_timer",
        "log_time",
        "list_entries",
        "create_team_task",
        "get_paid_summary",
        "set_paid_range",
        "get_metrics",
        "invite_member",
      ]),
    );
  });

  it("tells the agent to ask before starting or stopping the timer", async () => {
    const { instructions } = await ask(userId, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1.0.0" },
    });

    expect(instructions).toMatch(/ask.*before.*start/i);
    expect(instructions).toContain("confirmedByUser");
  });

  it("acts as the person the token names", async () => {
    const result = await ask(userId, "tools/call", { name: "whoami", arguments: {} });

    expect(result.structuredContent).toMatchObject({ you: { name: "Ana" }, workspace: { name: "Studio" } });
  });

  it("does nothing for someone without access to a workspace", async () => {
    const stranger = (await createUser(db, "x@test.dev")).id;

    const result = await ask(stranger, "tools/call", { name: "whoami", arguments: {} });

    expect(result).toMatchObject({ isError: true, structuredContent: { error: "noAccess" } });
  });
});
