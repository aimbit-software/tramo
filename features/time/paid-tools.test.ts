import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { paidSummaryTool, payablePeopleTool, setEntryPaidTool, setRangePaidTool } from "@/features/time/paid-tools";
import type { AgentAccess } from "@/lib/access/agent";
import { agentContext, runTool } from "@/lib/testing/agent";
import { createTestDb, createUser, type TestDb } from "@/lib/testing/db";

const AR = "America/Argentina/Buenos_Aires"; // UTC-3
const at = (iso: string) => new Date(iso);

let db: TestDb;
let ana: AgentAccess;
let admin: AgentAccess;
let beto: string;
let web: string;
let app: string;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.reset();
  const anaUser = await createUser(db, "ana@test.dev", "Ana");
  const bossUser = await createUser(db, "boss@test.dev", "Boss");
  beto = (await createUser(db, "beto@test.dev", "Beto")).id;
  const workspace = await db.prisma.workspace.create({
    data: {
      name: "Studio",
      members: {
        create: [
          { userId: anaUser.id, role: "MEMBER", status: "ACTIVE" },
          { userId: beto, role: "MEMBER", status: "ACTIVE" },
          { userId: bossUser.id, role: "ADMIN", status: "ACTIVE" },
        ],
      },
    },
  });
  const base = { timeZone: AR, workspaceId: workspace.id, workspaceName: "Studio" };
  ana = { ...base, userId: anaUser.id, name: "Ana", email: "ana@test.dev", isAdmin: false };
  admin = { ...base, userId: bossUser.id, name: "Boss", email: "boss@test.dev", isAdmin: true };
  const project = (name: string) =>
    db.prisma.project
      .create({
        data: {
          workspaceId: workspace.id,
          name,
          color: "blue",
          members: { create: [{ userId: anaUser.id, role: "TRACKER" }, { userId: beto, role: "TRACKER" }] },
        },
      })
      .then(({ id }) => id);
  web = await project("Web");
  app = await project("App");

  const block = (userId: string, projectId: string, start: string, end: string) =>
    db.prisma.timeEntry.create({ data: { userId, projectId, startedAt: at(start), endedAt: at(end) } });
  await block(ana.userId, web, "2026-12-01T12:00:00Z", "2026-12-01T13:00:00Z");
  await block(ana.userId, app, "2026-12-02T12:00:00Z", "2026-12-02T12:30:00Z");
  await block(beto, web, "2026-12-01T12:00:00Z", "2026-12-01T14:00:00Z");
});

const as = (access: AgentAccess) => agentContext(db, access, at("2026-12-17T15:00:00Z"));
const december = { from: "2026-12-01", to: "2026-12-31" };

describe("get_paid_summary", () => {
  it("counts a member's own blocks in a range, paid and not, and per day", async () => {
    expect(await runTool(paidSummaryTool, as(ana), december)).toEqual({
      ok: true,
      data: {
        unpaidBlocks: 2,
        unpaidMinutes: 90,
        paidBlocks: 0,
        days: [
          { day: "2026-12-01", paid: 0, unpaid: 1 },
          { day: "2026-12-02", paid: 0, unpaid: 1 },
        ],
      },
    });
  });

  it("narrows to one project", async () => {
    expect(await runTool(paidSummaryTool, as(ana), { ...december, projectId: app })).toMatchObject({
      ok: true,
      data: { unpaidBlocks: 1, unpaidMinutes: 30 },
    });
  });

  it("covers the whole team for an admin, or the one person they name", async () => {
    expect(await runTool(paidSummaryTool, as(admin), december)).toMatchObject({ data: { unpaidMinutes: 210 } });
    expect(await runTool(paidSummaryTool, as(admin), { ...december, personId: beto })).toMatchObject({
      data: { unpaidMinutes: 120 },
    });
  });

  it("keeps a member to their own hours, whoever they name", async () => {
    expect(await runTool(paidSummaryTool, as(ana), { ...december, personId: beto })).toMatchObject({
      data: { unpaidMinutes: 90 },
    });
  });

  it("takes a range in order, a year at most", () => {
    expect(paidSummaryTool.input.safeParse({ from: "2026-12-31", to: "2026-12-01" }).success).toBe(false);
    expect(paidSummaryTool.input.safeParse({ from: "2025-01-01", to: "2026-12-31" }).success).toBe(false);
  });
});

describe("set_paid_range", () => {
  it("only marks once the person said yes", () => {
    expect(setRangePaidTool.input.safeParse({ ...december, paid: true }).success).toBe(false);
  });

  it("marks the range and says how it stands now", async () => {
    const result = await runTool(setRangePaidTool, as(admin), {
      ...december,
      personId: beto,
      paid: true,
      confirmedByUser: true,
    });

    expect(result).toMatchObject({ ok: true, data: { unpaidBlocks: 0, paidBlocks: 1 } });
    expect(await db.prisma.timeEntry.count({ where: { paidAt: { not: null } } })).toBe(1);
  });
});

describe("list_payable_people", () => {
  it("names whoever has hours, for an admin only", async () => {
    expect(await runTool(payablePeopleTool, as(admin))).toEqual({
      ok: true,
      data: {
        people: [
          { id: ana.userId, name: "Ana" },
          { id: beto, name: "Beto" },
        ],
      },
    });
    expect(await runTool(payablePeopleTool, as(ana))).toMatchObject({ ok: false, error: "adminOnly" });
  });
});

describe("set_entry_paid", () => {
  it("marks one of the person's blocks, and takes the mark off", async () => {
    const entry = await db.prisma.timeEntry.findFirstOrThrow({ where: { userId: ana.userId, projectId: web } });

    expect(await runTool(setEntryPaidTool, as(ana), { entryId: entry.id, paid: true })).toEqual({
      ok: true,
      data: { entryId: entry.id, paid: true },
    });
    expect(await runTool(setEntryPaidTool, as(ana), { entryId: entry.id, paid: false })).toMatchObject({
      data: { paid: false },
    });
  });

  it("leaves someone else's block alone", async () => {
    const theirs = await db.prisma.timeEntry.findFirstOrThrow({ where: { userId: beto } });

    expect(await runTool(setEntryPaidTool, as(ana), { entryId: theirs.id, paid: true })).toMatchObject({
      ok: false,
      error: "forbidden",
    });
  });
});
