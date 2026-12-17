import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { deleteEntryTool, listEntriesTool, logTimeTool, updateEntryTool } from "@/features/time/entry-tools";
import type { AgentAccess } from "@/lib/access/agent";
import { agentContext, runTool } from "@/lib/testing/agent";
import { createTestDb, createUser, type TestDb } from "@/lib/testing/db";

const AR = "America/Argentina/Buenos_Aires"; // UTC-3
const NOW = "2026-12-17T15:00:00Z";
const at = (iso: string) => new Date(iso);

let db: TestDb;
let ana: AgentAccess;
let beto: string;
let web: string;
let app: string;
let design: string;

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
  const workspace = await db.prisma.workspace.create({
    data: {
      name: "Studio",
      members: {
        create: [
          { userId: user.id, role: "MEMBER", status: "ACTIVE" },
          { userId: beto, role: "MEMBER", status: "ACTIVE" },
        ],
      },
    },
  });
  ana = {
    userId: user.id,
    name: "Ana",
    email: "ana@test.dev",
    timeZone: AR,
    workspaceId: workspace.id,
    workspaceName: "Studio",
    isAdmin: false,
  };
  const project = (name: string) =>
    db.prisma.project
      .create({
        data: {
          workspaceId: workspace.id,
          name,
          color: "blue",
          members: { create: [{ userId: user.id, role: "TRACKER" }, { userId: beto, role: "TRACKER" }] },
        },
      })
      .then(({ id }) => id);
  web = await project("Web");
  app = await project("App");
  design = (
    await db.prisma.task.create({
      data: { workspaceId: workspace.id, name: "Diseño", nameKey: "diseño", createdById: user.id },
    })
  ).id;
});

const as = (access: AgentAccess = ana, now = NOW) => agentContext(db, access, at(now));

function block(start: string, end: string, over: { userId?: string; projectId?: string; description?: string } = {}) {
  return db.prisma.timeEntry.create({
    data: { userId: ana.userId, projectId: web, startedAt: at(start), endedAt: at(end), source: "MANUAL", ...over },
  });
}

describe("log_time", () => {
  it("logs a finished block on the person's clock", async () => {
    const result = await runTool(logTimeTool, as(), {
      projectId: web,
      teamTaskId: design,
      description: "Wireframes",
      day: "2026-12-16",
      start: "09:00",
      end: "11:30",
    });

    expect(result).toMatchObject({
      ok: true,
      data: {
        entry: {
          project: { id: web, name: "Web" },
          teamTask: { id: design, name: "Diseño" },
          description: "Wireframes",
          startedAt: "2026-12-16T12:00:00.000Z",
          endedAt: "2026-12-16T14:30:00.000Z",
          workedMinutes: 150,
          paid: false,
        },
      },
    });
  });

  it("takes how long it lasted instead of when it ended", async () => {
    const result = await runTool(logTimeTool, as(), { projectId: web, day: "2026-12-16", start: "09:00", end: "1h30" });

    expect(result).toMatchObject({ ok: true, data: { entry: { workedMinutes: 90 } } });
  });

  it("says what's wrong with the times, field by field", async () => {
    const result = await runTool(logTimeTool, as(), { projectId: web, day: "2026-12-17", start: "11:00", end: "13:00" });

    expect(result).toMatchObject({ ok: false, error: "invalidTimes" });
    expect(result.ok || result.message).toContain("end: future");
  });

  it("won't overlap another of the person's blocks", async () => {
    await block("2026-12-16T13:00:00Z", "2026-12-16T14:00:00Z");

    const result = await runTool(logTimeTool, as(), { projectId: web, day: "2026-12-16", start: "09:30", end: "10:30" });

    expect(result).toMatchObject({ ok: false, error: "overlap" });
  });
});

describe("list_entries", () => {
  beforeEach(async () => {
    await block("2026-12-10T12:00:00Z", "2026-12-10T13:00:00Z", { description: "landing" });
    await block("2026-12-11T12:00:00Z", "2026-12-11T12:30:00Z", { description: "app", projectId: app });
    await block("2026-12-12T12:00:00Z", "2026-12-12T14:00:00Z", { description: "de Beto", userId: beto });
    await db.prisma.timeEntry.updateMany({
      where: { description: "landing" },
      data: { paidAt: at("2026-12-15T12:00:00Z"), paidById: ana.userId },
    });
  });

  it("lists everyone's blocks in the person's projects, newest first, with their totals", async () => {
    const result = await runTool(listEntriesTool, as());

    expect(result).toMatchObject({ ok: true, data: { blocks: 3, workedMinutes: 210, nextCursor: null } });
    expect(result.ok && result.data.entries).toMatchObject([
      { description: "de Beto", person: { id: beto, name: "Beto" }, workedMinutes: 120, paid: false },
      { description: "app", project: { id: app, name: "App" } },
      { description: "landing", paid: true, paidAt: "2026-12-15T12:00:00.000Z" },
    ]);
  });

  it("filters by person, project, days and whether they're paid", async () => {
    const descriptions = async (input: Record<string, unknown>) => {
      const result = await runTool(listEntriesTool, as(), input);
      return result.ok ? (result.data.entries as { description: string }[]).map((entry) => entry.description) : result;
    };

    expect(await descriptions({ personId: beto })).toEqual(["de Beto"]);
    expect(await descriptions({ projectId: app })).toEqual(["app"]);
    expect(await descriptions({ from: "2026-12-10", to: "2026-12-11" })).toEqual(["app", "landing"]);
    expect(await descriptions({ paid: "paid" })).toEqual(["landing"]);
    expect(await descriptions({ paid: "unpaid", personId: ana.userId })).toEqual(["app"]);
    expect(await descriptions({ text: "LANDING" })).toEqual(["landing"]);
  });
});

describe("update_entry", () => {
  it("changes only what it's given, and keeps the times to the second", async () => {
    const entry = await block("2026-12-16T12:00:07Z", "2026-12-16T13:00:00Z", { description: "viejo" });

    const result = await runTool(updateEntryTool, as(), { entryId: entry.id, description: "nuevo", teamTaskId: design });

    expect(result).toMatchObject({
      ok: true,
      data: { entry: { description: "nuevo", teamTask: { id: design }, startedAt: "2026-12-16T12:00:07.000Z" } },
    });
  });

  it("moves its times on the person's clock", async () => {
    const entry = await block("2026-12-16T12:00:00Z", "2026-12-16T13:00:00Z");

    const result = await runTool(updateEntryTool, as(), {
      entryId: entry.id,
      day: "2026-12-15",
      start: "10:00",
      end: "10:45",
    });

    expect(result).toMatchObject({
      ok: true,
      data: { entry: { startedAt: "2026-12-15T13:00:00.000Z", workedMinutes: 45 } },
    });
  });

  it("takes the day and both times together, or none of them", () => {
    expect(updateEntryTool.input.safeParse({ entryId: "e1", start: "10:00" }).success).toBe(false);
  });

  it("leaves someone else's block alone", async () => {
    const theirs = await block("2026-12-16T12:00:00Z", "2026-12-16T13:00:00Z", { userId: beto });

    expect(await runTool(updateEntryTool, as(), { entryId: theirs.id, description: "mío" })).toMatchObject({
      ok: false,
      error: "forbidden",
    });
  });
});

describe("delete_entry", () => {
  it("only deletes once the person said yes", () => {
    expect(deleteEntryTool.input.safeParse({ entryId: "e1" }).success).toBe(false);
  });

  it("deletes the person's block", async () => {
    const entry = await block("2026-12-16T12:00:00Z", "2026-12-16T13:00:00Z");

    expect(await runTool(deleteEntryTool, as(), { entryId: entry.id, confirmedByUser: true })).toEqual({
      ok: true,
      data: { deleted: entry.id },
    });
    expect(await db.prisma.timeEntry.count()).toBe(0);
  });

  it("says when there's no such block", async () => {
    expect(await runTool(deleteEntryTool, as(), { entryId: "nope", confirmedByUser: true })).toMatchObject({
      ok: false,
      error: "notFound",
    });
  });
});
