import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { loadAgentAccess } from "@/lib/access/agent";
import { createTestDb, createUser, type TestDb } from "@/lib/testing/db";

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.reset();
});

const workspace = (name: string) => db.prisma.workspace.create({ data: { name } });

describe("loadAgentAccess", () => {
  it("gives an active member's agent their workspace, role and time zone", async () => {
    const ana = await createUser(db, "ana@test.dev", "Ana");
    await db.prisma.user.update({ where: { id: ana.id }, data: { timeZone: "Europe/Madrid" } });
    const studio = await workspace("Studio");
    await db.prisma.workspaceMember.create({ data: { workspaceId: studio.id, userId: ana.id, role: "ADMIN", status: "ACTIVE" } });

    expect(await loadAgentAccess(db.prisma, ana.id)).toEqual({
      userId: ana.id,
      name: "Ana",
      email: "ana@test.dev",
      timeZone: "Europe/Madrid",
      workspaceId: studio.id,
      workspaceName: "Studio",
      isAdmin: true,
    });
  });

  it("lets nobody in while their access is pending or rejected", async () => {
    const ben = await createUser(db, "ben@test.dev");
    const cleo = await createUser(db, "cleo@test.dev");
    const studio = await workspace("Studio");
    await db.prisma.workspaceMember.createMany({
      data: [
        { workspaceId: studio.id, userId: ben.id, role: "MEMBER", status: "PENDING" },
        { workspaceId: studio.id, userId: cleo.id, role: "ADMIN", status: "REJECTED" },
      ],
    });

    expect(await loadAgentAccess(db.prisma, ben.id)).toBeNull();
    expect(await loadAgentAccess(db.prisma, cleo.id)).toBeNull();
  });

  it("lets nobody in for a user that doesn't exist", async () => {
    expect(await loadAgentAccess(db.prisma, "ghost")).toBeNull();
  });

  it("acts in the first workspace joined, like the app", async () => {
    const dana = await createUser(db, "dana@test.dev");
    const first = await workspace("First");
    const second = await workspace("Second");
    await db.prisma.workspaceMember.create({
      data: { workspaceId: first.id, userId: dana.id, role: "MEMBER", status: "ACTIVE", createdAt: new Date("2026-01-01") },
    });
    await db.prisma.workspaceMember.create({
      data: { workspaceId: second.id, userId: dana.id, role: "ADMIN", status: "ACTIVE", createdAt: new Date("2026-06-01") },
    });

    expect(await loadAgentAccess(db.prisma, dana.id)).toMatchObject({ workspaceId: first.id, isAdmin: false });
  });
});
