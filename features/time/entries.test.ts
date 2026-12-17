import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createManualEntry, deleteEntry, updateEntry } from "@/features/time/entries";
import { createTestDb, createUser, type TestDb } from "@/lib/testing/db";

let db: TestDb;
let workspaceId: string;
let ana: string;
let beto: string;
let projectA: string;
let projectB: string;

const at = (iso: string) => new Date(iso);

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.reset();
  ana = (await createUser(db, "ana@test.dev")).id;
  beto = (await createUser(db, "beto@test.dev")).id;
  const workspace = await db.prisma.workspace.create({
    data: {
      name: "Test",
      members: {
        create: [
          { userId: ana, role: "MEMBER", status: "ACTIVE" },
          { userId: beto, role: "MEMBER", status: "ACTIVE" },
        ],
      },
    },
  });
  workspaceId = workspace.id;
  projectA = (
    await db.prisma.project.create({
      data: {
        workspaceId,
        name: "A",
        color: "blue",
        members: { create: [{ userId: ana, role: "TRACKER" }, { userId: beto, role: "TRACKER" }] },
      },
    })
  ).id;
  projectB = (
    await db.prisma.project.create({
      data: { workspaceId, name: "B", color: "orange", members: { create: { userId: ana, role: "VIEWER" } } },
    })
  ).id;
});

const actor = (userId: string, isAdmin = false) => ({ userId, isAdmin });

async function anaEntry(start: string, end: string | null) {
  return db.prisma.timeEntry.create({
    data: { userId: ana, projectId: projectA, startedAt: at(start), endedAt: end ? at(end) : null },
  });
}

describe("createManualEntry", () => {
  it("adds a block flagged as manual", async () => {
    const result = await createManualEntry(db.prisma, {
      actor: actor(ana),
      workspaceId,
      projectId: projectA,
      description: "Reunión",
      startedAt: at("2026-09-23T12:00:00Z"),
      endedAt: at("2026-09-23T13:00:00Z"),
    });

    const created = await db.prisma.timeEntry.findFirstOrThrow();
    expect(result).toEqual({ ok: true, entryId: created.id });
    expect(created).toMatchObject({ source: "MANUAL", description: "Reunión" });
  });

  it("refuses a block that overlaps another one", async () => {
    await anaEntry("2026-09-23T12:00:00Z", "2026-09-23T13:00:00Z");

    expect(
      await createManualEntry(db.prisma, {
        actor: actor(ana),
        workspaceId,
        projectId: projectA,
        description: "",
        startedAt: at("2026-09-23T12:30:00Z"),
        endedAt: at("2026-09-23T14:00:00Z"),
      }),
    ).toEqual({ ok: false, reason: "overlap" });
  });

  it("accepts a block that starts exactly when another ends", async () => {
    await anaEntry("2026-09-23T12:00:00Z", "2026-09-23T13:00:00Z");

    expect(
      await createManualEntry(db.prisma, {
        actor: actor(ana),
        workspaceId,
        projectId: projectA,
        description: "",
        startedAt: at("2026-09-23T13:00:00Z"),
        endedAt: at("2026-09-23T14:00:00Z"),
      }),
    ).toMatchObject({ ok: true });
  });

  it("treats a running timer as occupying its time", async () => {
    await anaEntry("2026-09-23T12:00:00Z", null);

    expect(
      await createManualEntry(db.prisma, {
        actor: actor(ana),
        workspaceId,
        projectId: projectA,
        description: "",
        startedAt: at("2026-09-23T12:30:00Z"),
        endedAt: at("2026-09-23T12:45:00Z"),
      }),
    ).toEqual({ ok: false, reason: "overlap" });
  });

  it("does not compare against other people's blocks", async () => {
    await db.prisma.timeEntry.create({
      data: { userId: beto, projectId: projectA, startedAt: at("2026-09-23T12:00:00Z"), endedAt: at("2026-09-23T13:00:00Z") },
    });

    expect(
      await createManualEntry(db.prisma, {
        actor: actor(ana),
        workspaceId,
        projectId: projectA,
        description: "",
        startedAt: at("2026-09-23T12:00:00Z"),
        endedAt: at("2026-09-23T13:00:00Z"),
      }),
    ).toMatchObject({ ok: true });
  });

  it("refuses projects where the person only views", async () => {
    expect(
      await createManualEntry(db.prisma, {
        actor: actor(ana),
        workspaceId,
        projectId: projectB,
        description: "",
        startedAt: at("2026-09-23T12:00:00Z"),
        endedAt: at("2026-09-23T13:00:00Z"),
      }),
    ).toEqual({ ok: false, reason: "cannotTrack" });
  });
});

describe("updateEntry", () => {
  const change = (entryId: string, who: { userId: string; isAdmin: boolean }, start: string, end: string, projectId = projectA) =>
    updateEntry(db.prisma, {
      actor: who,
      workspaceId,
      entryId,
      projectId,
      description: "Editado",
      startedAt: at(start),
      endedAt: at(end),
    });

  it("lets people fix their own blocks, flagging the edit", async () => {
    const entry = await anaEntry("2026-09-23T12:00:00Z", "2026-09-23T13:00:00Z");

    expect(await change(entry.id, actor(ana), "2026-09-23T11:30:00Z", "2026-09-23T13:00:00Z")).toEqual({ ok: true });
    const updated = await db.prisma.timeEntry.findUniqueOrThrow({ where: { id: entry.id } });
    expect(updated).toMatchObject({ startedAt: at("2026-09-23T11:30:00Z"), description: "Editado" });
    expect(updated.editedAt).toBeInstanceOf(Date);
  });

  it("does not collide with the block being edited", async () => {
    const entry = await anaEntry("2026-09-23T12:00:00Z", "2026-09-23T13:00:00Z");

    expect(await change(entry.id, actor(ana), "2026-09-23T12:15:00Z", "2026-09-23T13:15:00Z")).toEqual({ ok: true });
  });

  it("refuses edits that create an overlap", async () => {
    await anaEntry("2026-09-23T14:00:00Z", "2026-09-23T15:00:00Z");
    const entry = await anaEntry("2026-09-23T12:00:00Z", "2026-09-23T13:00:00Z");

    expect(await change(entry.id, actor(ana), "2026-09-23T12:00:00Z", "2026-09-23T14:30:00Z")).toEqual({
      ok: false,
      reason: "overlap",
    });
  });

  it("keeps other members' blocks off limits, but not for admins", async () => {
    const entry = await anaEntry("2026-09-23T12:00:00Z", "2026-09-23T13:00:00Z");

    expect(await change(entry.id, actor(beto), "2026-09-23T12:00:00Z", "2026-09-23T13:30:00Z")).toEqual({
      ok: false,
      reason: "forbidden",
    });
    expect(await change(entry.id, actor(beto, true), "2026-09-23T12:00:00Z", "2026-09-23T13:30:00Z")).toEqual({
      ok: true,
    });
  });

  it("leaves a running timer to the timer", async () => {
    const entry = await anaEntry("2026-09-23T12:00:00Z", null);

    expect(await change(entry.id, actor(ana), "2026-09-23T11:00:00Z", "2026-09-23T12:30:00Z")).toEqual({
      ok: false,
      reason: "running",
    });
  });

  it("only moves a block to a project its owner tracks", async () => {
    const entry = await anaEntry("2026-09-23T12:00:00Z", "2026-09-23T13:00:00Z");

    expect(await change(entry.id, actor(ana), "2026-09-23T12:00:00Z", "2026-09-23T13:00:00Z", projectB)).toEqual({
      ok: false,
      reason: "cannotTrack",
    });
  });

  it("keeps a block's pauses when its times change, and refuses a span they don't fit in", async () => {
    const entry = await db.prisma.timeEntry.create({
      data: {
        userId: ana,
        projectId: projectA,
        startedAt: at("2026-09-23T12:00:00Z"),
        endedAt: at("2026-09-23T14:00:00Z"),
        pausedSeconds: 1800,
      },
    });

    expect(await change(entry.id, actor(ana), "2026-09-23T12:00:00Z", "2026-09-23T13:00:00Z")).toEqual({ ok: true });
    expect(await db.prisma.timeEntry.findUniqueOrThrow({ where: { id: entry.id } })).toMatchObject({
      endedAt: at("2026-09-23T13:00:00Z"),
      pausedSeconds: 1800,
    });

    expect(await change(entry.id, actor(ana), "2026-09-23T12:00:00Z", "2026-09-23T12:30:00Z")).toEqual({
      ok: false,
      reason: "pausesTooLong",
    });
  });

  it("leaves the times alone when the person didn't touch them", async () => {
    // A task paused overnight: 26 hours from play to stop, which the form's
    // day and two times can't express. Renaming it must not shorten it.
    const entry = await db.prisma.timeEntry.create({
      data: {
        userId: ana,
        projectId: projectA,
        startedAt: at("2026-09-22T20:00:30Z"),
        endedAt: at("2026-09-23T22:00:45Z"),
        pausedSeconds: 82_800,
      },
    });

    expect(
      await updateEntry(db.prisma, {
        actor: actor(ana),
        workspaceId,
        entryId: entry.id,
        projectId: projectA,
        description: "Renombrado",
        startedAt: at("2026-09-22T20:00:00Z"),
        endedAt: at("2026-09-22T22:00:00Z"),
        keepTimes: true,
      }),
    ).toEqual({ ok: true });

    const updated = await db.prisma.timeEntry.findUniqueOrThrow({ where: { id: entry.id } });
    expect(updated).toMatchObject({
      description: "Renombrado",
      startedAt: at("2026-09-22T20:00:30Z"),
      endedAt: at("2026-09-23T22:00:45Z"),
      pausedSeconds: 82_800,
    });
    expect(updated.editedAt).toBeInstanceOf(Date);
  });
});

describe("a block marked as paid", () => {
  const markedAt = at("2026-09-25T12:00:00Z");
  const block = { startedAt: at("2026-09-23T12:00:00Z"), endedAt: at("2026-09-23T13:00:00Z") };

  async function paidEntry() {
    return db.prisma.timeEntry.create({
      data: { userId: ana, projectId: projectA, ...block, paidAt: markedAt, paidById: ana },
    });
  }

  const edit = (entryId: string, what: Partial<Parameters<typeof updateEntry>[1]>) =>
    updateEntry(db.prisma, {
      actor: actor(ana),
      workspaceId,
      entryId,
      projectId: projectA,
      description: "",
      ...block,
      ...what,
    });

  const paidAt = async (id: string) => (await db.prisma.timeEntry.findUniqueOrThrow({ where: { id } })).paidAt;

  it("loses the mark when its times change: what was paid no longer matches", async () => {
    const entry = await paidEntry();

    expect(await edit(entry.id, { endedAt: at("2026-09-23T14:00:00Z") })).toEqual({ ok: true });

    expect(await db.prisma.timeEntry.findUniqueOrThrow({ where: { id: entry.id } })).toMatchObject({
      paidAt: null,
      paidById: null,
    });
  });

  it("loses it too when it moves to another time of the same length", async () => {
    const entry = await paidEntry();

    await edit(entry.id, { startedAt: at("2026-09-23T15:00:00Z"), endedAt: at("2026-09-23T16:00:00Z") });

    expect(await paidAt(entry.id)).toBeNull();
  });

  it("keeps it when the form left the times alone", async () => {
    const entry = await paidEntry();

    await edit(entry.id, { description: "Otra cosa", keepTimes: true });

    expect(await paidAt(entry.id)).toEqual(markedAt);
  });

  it("keeps it when only what the block is about changes", async () => {
    const entry = await paidEntry();

    expect(await edit(entry.id, { description: "Otra cosa" })).toEqual({ ok: true });

    expect(await paidAt(entry.id)).toEqual(markedAt);
  });

  it("starts unpaid when it's added by hand", async () => {
    await createManualEntry(db.prisma, { actor: actor(ana), workspaceId, projectId: projectA, description: "", ...block });

    expect((await db.prisma.timeEntry.findFirstOrThrow()).paidAt).toBeNull();
  });
});

describe("blocks on a shared task", () => {
  let taskId: string;
  let theirs: string;

  beforeEach(async () => {
    taskId = (await db.prisma.task.create({ data: { workspaceId, name: "Daily", nameKey: "daily" } })).id;
    const other = await db.prisma.workspace.create({ data: { name: "Other" } });
    theirs = (await db.prisma.task.create({ data: { workspaceId: other.id, name: "Daily", nameKey: "daily" } })).id;
  });

  const block = { startedAt: at("2026-09-23T12:00:00Z"), endedAt: at("2026-09-23T13:00:00Z") };

  it("files a manual block under a shared task", async () => {
    expect(
      await createManualEntry(db.prisma, {
        actor: actor(ana),
        workspaceId,
        projectId: projectA,
        description: "",
        taskId,
        ...block,
      }),
    ).toMatchObject({ ok: true });

    expect(await db.prisma.timeEntry.findFirstOrThrow()).toMatchObject({ taskId });
  });

  it("moves a block that already exists onto a shared task, and off it again", async () => {
    const entry = await anaEntry("2026-09-23T12:00:00Z", "2026-09-23T13:00:00Z");
    const edit = (task: string | null) =>
      updateEntry(db.prisma, {
        actor: actor(ana),
        workspaceId,
        entryId: entry.id,
        projectId: projectA,
        description: "Landing",
        taskId: task,
        ...block,
        keepTimes: true,
      });

    expect(await edit(taskId)).toEqual({ ok: true });
    expect(await db.prisma.timeEntry.findUniqueOrThrow({ where: { id: entry.id } })).toMatchObject({
      taskId,
      description: "Landing",
    });

    expect(await edit(null)).toEqual({ ok: true });
    expect(await db.prisma.timeEntry.findUniqueOrThrow({ where: { id: entry.id } })).toMatchObject({ taskId: null });
  });

  it("leaves the shared task alone when the edit doesn't mention it", async () => {
    const entry = await db.prisma.timeEntry.create({
      data: { userId: ana, projectId: projectA, taskId, ...block },
    });

    await updateEntry(db.prisma, {
      actor: actor(ana),
      workspaceId,
      entryId: entry.id,
      projectId: projectA,
      description: "Editado",
      ...block,
    });

    expect(await db.prisma.timeEntry.findUniqueOrThrow({ where: { id: entry.id } })).toMatchObject({ taskId });
  });

  it("refuses a task that isn't this workspace's", async () => {
    expect(
      await createManualEntry(db.prisma, {
        actor: actor(ana),
        workspaceId,
        projectId: projectA,
        description: "",
        taskId: theirs,
        ...block,
      }),
    ).toEqual({ ok: false, reason: "unknownTask" });

    const entry = await anaEntry("2026-09-23T12:00:00Z", "2026-09-23T13:00:00Z");
    expect(
      await updateEntry(db.prisma, {
        actor: actor(ana),
        workspaceId,
        entryId: entry.id,
        projectId: projectA,
        description: "",
        taskId: theirs,
        ...block,
      }),
    ).toEqual({ ok: false, reason: "unknownTask" });
  });
});

describe("deleteEntry", () => {
  it("deletes your own block, not someone else's unless you're an admin", async () => {
    const entry = await anaEntry("2026-09-23T12:00:00Z", "2026-09-23T13:00:00Z");

    expect(await deleteEntry(db.prisma, { actor: actor(beto), workspaceId, entryId: entry.id })).toEqual({
      ok: false,
      reason: "forbidden",
    });
    expect(await deleteEntry(db.prisma, { actor: actor(ana), workspaceId, entryId: entry.id })).toEqual({ ok: true });
    expect(await db.prisma.timeEntry.count()).toBe(0);
  });

  it("ignores entries of other workspaces", async () => {
    const entry = await anaEntry("2026-09-23T12:00:00Z", "2026-09-23T13:00:00Z");
    const other = await db.prisma.workspace.create({ data: { name: "Other" } });

    expect(await deleteEntry(db.prisma, { actor: actor(ana, true), workspaceId: other.id, entryId: entry.id })).toEqual({
      ok: false,
      reason: "notFound",
    });
  });
});
