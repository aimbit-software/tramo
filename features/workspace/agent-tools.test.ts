import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { renameWorkspaceTool } from "@/features/workspace/agent-tools";
import type { AgentAccess } from "@/lib/access/agent";
import { agentContext, runTool } from "@/lib/testing/agent";
import { createTestDb, createUser, type TestDb } from "@/lib/testing/db";

let db: TestDb;
let admin: AgentAccess;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.reset();
  const boss = await createUser(db, "boss@test.dev", "Boss");
  const workspace = await db.prisma.workspace.create({ data: { name: "Studio" } });
  admin = {
    userId: boss.id,
    name: "Boss",
    email: "boss@test.dev",
    timeZone: "UTC",
    workspaceId: workspace.id,
    workspaceName: "Studio",
    isAdmin: true,
  };
});

describe("rename_workspace", () => {
  it("renames the admin's workspace", async () => {
    const result = await runTool(renameWorkspaceTool, agentContext(db, admin, new Date()), { name: "  Estudio " });

    expect(result).toEqual({ ok: true, data: { workspace: { id: admin.workspaceId, name: "Estudio" } } });
  });

  it("turns away an empty name", () => {
    expect(renameWorkspaceTool.input.safeParse({ name: "  " }).success).toBe(false);
  });
});
