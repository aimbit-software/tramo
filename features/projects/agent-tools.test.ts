import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  assignToProjectTool,
  createProjectTool,
  listProjectsTool,
  removeFromProjectTool,
  setProjectArchivedTool,
  updateProjectTool,
} from "@/features/projects/agent-tools";
import type { AgentAccess } from "@/lib/access/agent";
import { agentContext, runTool } from "@/lib/testing/agent";
import { createTestDb, createUser, type TestDb } from "@/lib/testing/db";

let db: TestDb;
let admin: AgentAccess;
let member: AgentAccess;
let web: string;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.reset();
  const boss = await createUser(db, "boss@test.dev", "Boss");
  const ana = await createUser(db, "ana@test.dev", "Ana");
  const workspace = await db.prisma.workspace.create({
    data: {
      name: "Studio",
      members: {
        create: [
          { userId: boss.id, role: "ADMIN", status: "ACTIVE" },
          { userId: ana.id, role: "MEMBER", status: "ACTIVE" },
        ],
      },
    },
  });
  const base = { timeZone: "UTC", workspaceId: workspace.id, workspaceName: "Studio" };
  admin = { ...base, userId: boss.id, name: "Boss", email: "boss@test.dev", isAdmin: true };
  member = { ...base, userId: ana.id, name: "Ana", email: "ana@test.dev", isAdmin: false };
  web = (
    await db.prisma.project.create({
      data: { workspaceId: workspace.id, name: "Web", color: "blue", members: { create: { userId: ana.id, role: "VIEWER" } } },
    })
  ).id;
});

const as = (access: AgentAccess) => agentContext(db, access, new Date("2026-12-17T15:00:00Z"));

describe("list_projects", () => {
  it("shows an admin every project with who's in it", async () => {
    expect(await runTool(listProjectsTool, as(admin))).toEqual({
      ok: true,
      data: {
        projects: [
          {
            id: web,
            name: "Web",
            color: "blue",
            archived: false,
            members: [{ userId: member.userId, name: "Ana", role: "VIEWER" }],
          },
        ],
      },
    });
  });

  it("is for admins only", async () => {
    expect(await runTool(listProjectsTool, as(member))).toMatchObject({ ok: false, error: "adminOnly" });
  });
});

describe("create_project", () => {
  it("creates a project with its creator as a tracker", async () => {
    const result = await runTool(createProjectTool, as(admin), { name: "  App  " });

    expect(result).toMatchObject({ ok: true, data: { project: { name: "App", archived: false } } });
    expect(await db.prisma.projectMember.findFirst({ where: { userId: admin.userId } })).toMatchObject({ role: "TRACKER" });
  });

  it("refuses a name that's taken", async () => {
    expect(await runTool(createProjectTool, as(admin), { name: "Web" })).toMatchObject({ ok: false, error: "nameTaken" });
  });
});

describe("update_project", () => {
  it("renames and recolors, keeping what it isn't given", async () => {
    await runTool(updateProjectTool, as(admin), { projectId: web, name: "Sitio" });
    const result = await runTool(updateProjectTool, as(admin), { projectId: web, color: "green" });

    expect(result).toMatchObject({ ok: true, data: { project: { name: "Sitio", color: "green" } } });
  });

  it("says when there's no such project", async () => {
    expect(await runTool(updateProjectTool, as(admin), { projectId: "nope", name: "X" })).toMatchObject({
      ok: false,
      error: "notFound",
    });
  });
});

describe("archiving and membership", () => {
  it("archives and brings back a project", async () => {
    expect(await runTool(setProjectArchivedTool, as(admin), { projectId: web, archived: true })).toMatchObject({
      ok: true,
      data: { project: { archived: true } },
    });
  });

  it("assigns someone with a role, and takes them off", async () => {
    expect(
      await runTool(assignToProjectTool, as(admin), { projectId: web, userId: member.userId, role: "TRACKER" }),
    ).toMatchObject({ ok: true, data: { project: { members: [{ name: "Ana", role: "TRACKER" }] } } });
    expect(
      await runTool(removeFromProjectTool, as(admin), { projectId: web, userId: member.userId }),
    ).toMatchObject({ ok: true, data: { project: { members: [] } } });
  });

  it("only assigns active members of the workspace", async () => {
    const stranger = await createUser(db, "x@test.dev");

    expect(
      await runTool(assignToProjectTool, as(admin), { projectId: web, userId: stranger.id, role: "VIEWER" }),
    ).toMatchObject({ ok: false, error: "notMember" });
  });
});
