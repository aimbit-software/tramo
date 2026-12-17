import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  approveMemberTool,
  inviteMemberTool,
  listInvitationsTool,
  listMembersTool,
  rejectMemberTool,
  revokeInvitationTool,
  setMemberRoleTool,
} from "@/features/members/agent-tools";
import type { AgentAccess } from "@/lib/access/agent";
import { agentContext, runTool } from "@/lib/testing/agent";
import { createTestDb, createUser, type TestDb } from "@/lib/testing/db";

let db: TestDb;
let admin: AgentAccess;
let adminMembership: string;
let pending: string;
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
  const newcomer = await createUser(db, "new@test.dev", "Nuevo");
  const workspace = await db.prisma.workspace.create({ data: { name: "Studio" } });
  adminMembership = (
    await db.prisma.workspaceMember.create({
      data: { workspaceId: workspace.id, userId: boss.id, role: "ADMIN", status: "ACTIVE" },
    })
  ).id;
  pending = (
    await db.prisma.workspaceMember.create({
      data: { workspaceId: workspace.id, userId: newcomer.id, role: "MEMBER", status: "PENDING" },
    })
  ).id;
  web = (await db.prisma.project.create({ data: { workspaceId: workspace.id, name: "Web", color: "blue" } })).id;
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

const as = (access: AgentAccess = admin) => agentContext(db, access, new Date("2026-12-17T15:00:00Z"));

describe("members", () => {
  it("lists everyone in the workspace, with their role and status", async () => {
    expect(await runTool(listMembersTool, as())).toMatchObject({
      ok: true,
      data: {
        members: [
          { memberId: adminMembership, name: "Boss", email: "boss@test.dev", role: "ADMIN", status: "ACTIVE" },
          { memberId: pending, name: "Nuevo", role: "MEMBER", status: "PENDING" },
        ],
      },
    });
  });

  it("approves a request to join, and rejects one", async () => {
    expect(await runTool(approveMemberTool, as(), { memberId: pending })).toMatchObject({
      ok: true,
      data: { member: { status: "ACTIVE" } },
    });
    expect(await runTool(rejectMemberTool, as(), { memberId: pending, confirmedByUser: true })).toMatchObject({
      ok: true,
      data: { member: { status: "REJECTED" } },
    });
  });

  it("keeps the workspace with an admin", async () => {
    expect(await runTool(setMemberRoleTool, as(), { memberId: adminMembership, role: "MEMBER" })).toMatchObject({
      ok: false,
      error: "lastAdmin",
    });
    expect(await runTool(rejectMemberTool, as(), { memberId: adminMembership, confirmedByUser: true })).toMatchObject(
      { ok: false, error: "self" },
    );
  });

  it("is for admins only", async () => {
    expect(await runTool(listMembersTool, as({ ...admin, isAdmin: false }))).toMatchObject({
      ok: false,
      error: "adminOnly",
    });
  });
});

describe("invitations", () => {
  it("invites a Google email with projects, lists it and revokes it", async () => {
    const invited = await runTool(inviteMemberTool, as(), {
      email: " Someone@Test.dev ",
      role: "MEMBER",
      projects: [{ projectId: web, role: "TRACKER" }],
    });

    expect(invited).toMatchObject({ ok: true, data: { invited: "someone@test.dev" } });

    const listed = await runTool(listInvitationsTool, as());
    expect(listed).toMatchObject({
      ok: true,
      data: {
        invitations: [
          { email: "someone@test.dev", role: "MEMBER", projects: [{ projectId: web, name: "Web", role: "TRACKER" }] },
        ],
      },
    });

    const invitationId = listed.ok ? (listed.data.invitations as { id: string }[])[0]!.id : "";
    expect(await runTool(revokeInvitationTool, as(), { invitationId })).toEqual({
      ok: true,
      data: { revoked: invitationId },
    });
  });

  it("won't invite someone who's already in", async () => {
    expect(await runTool(inviteMemberTool, as(), { email: "boss@test.dev", role: "MEMBER" })).toMatchObject({
      ok: false,
      error: "alreadyMember",
    });
  });

  it("turns away what isn't an email", () => {
    expect(inviteMemberTool.input.safeParse({ email: "nope", role: "MEMBER" }).success).toBe(false);
  });
});
