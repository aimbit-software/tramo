import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { metricsTool } from "@/features/metrics/agent-tools";
import type { AgentAccess } from "@/lib/access/agent";
import { agentContext, runTool } from "@/lib/testing/agent";
import { createTestDb, createUser, type TestDb } from "@/lib/testing/db";

const at = (iso: string) => new Date(iso);

let db: TestDb;
let ana: AgentAccess;
let beto: string;
let web: string;
let hidden: string;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.reset();
  const user = await createUser(db, "ana@test.dev", "Ana");
  beto = (await createUser(db, "beto@test.dev", "Beto")).id;
  const workspace = await db.prisma.workspace.create({ data: { name: "Studio" } });
  ana = {
    userId: user.id,
    name: "Ana",
    email: "ana@test.dev",
    timeZone: "UTC",
    workspaceId: workspace.id,
    workspaceName: "Studio",
    isAdmin: false,
  };
  web = (
    await db.prisma.project.create({
      data: { workspaceId: workspace.id, name: "Web", color: "blue", members: { create: { userId: user.id, role: "VIEWER" } } },
    })
  ).id;
  hidden = (await db.prisma.project.create({ data: { workspaceId: workspace.id, name: "Secreto", color: "red" } })).id;

  const block = (userId: string, projectId: string, day: string, hours: number, description: string, paid = false) =>
    db.prisma.timeEntry.create({
      data: {
        userId,
        projectId,
        description,
        startedAt: at(`${day}T10:00:00Z`),
        endedAt: at(`${day}T${String(10 + hours).padStart(2, "0")}:00:00Z`),
        paidAt: paid ? at("2026-12-15T00:00:00Z") : null,
      },
    });
  await block(user.id, web, "2026-12-01", 2, "Landing", true);
  await block(beto, web, "2026-12-02", 3, "Landing");
  await block(beto, hidden, "2026-12-02", 5, "Secreto");
});

describe("get_metrics", () => {
  it("adds up the hours in the projects the person sees, by person, project and task", async () => {
    const result = await runTool(metricsTool, agentContext(db, ana, at("2026-12-17T15:00:00Z")), {
      from: "2026-12-01",
      to: "2026-12-31",
    });

    expect(result).toEqual({
      ok: true,
      data: {
        totalMinutes: 300,
        unpaidMinutes: 180,
        byPerson: [
          { id: beto, name: "Beto", minutes: 180, unpaidMinutes: 180 },
          { id: ana.userId, name: "Ana", minutes: 120, unpaidMinutes: 0 },
        ],
        byProject: [{ id: web, name: "Web", minutes: 300, unpaidMinutes: 180, blocks: 2, paidBlocks: 1 }],
        topTasks: [{ name: "Landing", project: "Web", minutes: 300 }],
      },
    });
  });

  it("takes a range in order, a year at most", () => {
    expect(metricsTool.input.safeParse({ from: "2026-12-31", to: "2026-12-01" }).success).toBe(false);
  });
});
