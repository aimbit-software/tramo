import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  createTeamTaskTool,
  getTimerTool,
  listTeamTasksTool,
  pauseTimerTool,
  resumeTimerTool,
  startTimerTool,
  stopTimerTool,
  whoamiTool,
} from "@/features/time/timer-tools";
import type { AgentAccess } from "@/lib/access/agent";
import { agentContext, runTool } from "@/lib/testing/agent";
import { createTestDb, createUser, type TestDb } from "@/lib/testing/db";

const AR = "America/Argentina/Buenos_Aires";
const at = (iso: string) => new Date(iso);

let db: TestDb;
let ana: AgentAccess;
let web: string;
let brand: string;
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
  const workspace = await db.prisma.workspace.create({
    data: { name: "Studio", members: { create: { userId: user.id, role: "MEMBER", status: "ACTIVE" } } },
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
  const project = (name: string, role: "TRACKER" | "VIEWER") =>
    db.prisma.project
      .create({ data: { workspaceId: workspace.id, name, color: "blue", members: { create: { userId: user.id, role } } } })
      .then(({ id }) => id);
  web = await project("Web", "TRACKER");
  brand = await project("Brand", "VIEWER");
  design = (
    await db.prisma.task.create({
      data: { workspaceId: workspace.id, name: "Diseño", nameKey: "diseño", createdById: user.id },
    })
  ).id;
});

const as = (now: string) => agentContext(db, ana, at(now));

describe("whoami", () => {
  it("tells the agent who it acts as, where it can log time and what's running", async () => {
    const result = await runTool(whoamiTool, as("2026-12-17T15:00:00Z"));

    expect(result).toEqual({
      ok: true,
      data: {
        you: { name: "Ana", email: "ana@test.dev", timeZone: AR, role: "member" },
        workspace: { id: ana.workspaceId, name: "Studio" },
        today: "2026-12-17",
        canLogTimeOn: [{ id: web, name: "Web" }],
        observes: [{ id: brand, name: "Brand" }],
        teamTasks: [{ id: design, name: "Diseño" }],
        timer: null,
      },
    });
  });
});

describe("start_timer", () => {
  it("only runs once the person said yes", () => {
    expect(startTimerTool.input.safeParse({ projectId: web, description: "Landing" }).success).toBe(false);
    expect(
      startTimerTool.input.safeParse({ projectId: web, description: "Landing", confirmedByUser: false }).success,
    ).toBe(false);
  });

  it("starts the person's timer, on a team task if asked", async () => {
    const started = await runTool(startTimerTool, as("2026-12-17T15:00:00Z"), {
      projectId: web,
      teamTaskId: design,
      description: "  Landing   page ",
      confirmedByUser: true,
    });

    expect(started).toMatchObject({
      ok: true,
      data: {
        timer: {
          state: "running",
          project: { id: web, name: "Web" },
          teamTask: { id: design, name: "Diseño" },
          description: "Landing page",
          startedAt: "2026-12-17T15:00:00.000Z",
          workedMinutes: 0,
        },
      },
    });
    expect(await runTool(getTimerTool, as("2026-12-17T15:45:00Z"))).toMatchObject({
      ok: true,
      data: { timer: { state: "running", workedMinutes: 45 } },
    });
  });

  it("refuses a project the person only observes, and says where they can log time", async () => {
    const result = await runTool(startTimerTool, as("2026-12-17T15:00:00Z"), {
      projectId: brand,
      description: "Logo",
      confirmedByUser: true,
    });

    expect(result).toMatchObject({ ok: false, error: "cannotTrack" });
    expect(result.ok || result.message).toContain("whoami");
    expect(await db.prisma.timeEntry.count()).toBe(0);
  });

  it("refuses a team task from somewhere else", async () => {
    const result = await runTool(startTimerTool, as("2026-12-17T15:00:00Z"), {
      projectId: web,
      teamTaskId: "elsewhere",
      confirmedByUser: true,
    });

    expect(result).toMatchObject({ ok: false, error: "unknownTask" });
  });
});

describe("pause, resume and stop", () => {
  beforeEach(async () => {
    await runTool(startTimerTool, as("2026-12-17T15:00:00Z"), {
      projectId: web,
      description: "Landing",
      confirmedByUser: true,
    });
  });

  it("leaves the pause out of the time worked", async () => {
    expect(await runTool(pauseTimerTool, as("2026-12-17T15:30:00Z"))).toMatchObject({
      ok: true,
      data: { timer: { state: "paused", workedMinutes: 30 } },
    });
    expect(await runTool(resumeTimerTool, as("2026-12-17T16:00:00Z"))).toMatchObject({
      ok: true,
      data: { timer: { state: "running", workedMinutes: 30 } },
    });

    const stopped = await runTool(stopTimerTool, as("2026-12-17T16:15:00Z"), { confirmedByUser: true });

    expect(stopped).toMatchObject({
      ok: true,
      data: {
        timer: null,
        finished: { project: { id: web, name: "Web" }, description: "Landing", workedMinutes: 45 },
      },
    });
  });

  it("only stops once the person said yes", () => {
    expect(stopTimerTool.input.safeParse({}).success).toBe(false);
  });

  it("says when there's nothing paused to resume", async () => {
    await runTool(stopTimerTool, as("2026-12-17T15:10:00Z"), { confirmedByUser: true });

    expect(await runTool(resumeTimerTool, as("2026-12-17T15:20:00Z"))).toMatchObject({
      ok: false,
      error: "nothingPaused",
    });
  });

  it("says when there was nothing to stop", async () => {
    await runTool(stopTimerTool, as("2026-12-17T15:10:00Z"), { confirmedByUser: true });

    expect(await runTool(stopTimerTool, as("2026-12-17T15:20:00Z"), { confirmedByUser: true })).toEqual({
      ok: true,
      data: { timer: null, finished: null },
    });
  });
});

describe("team tasks", () => {
  it("adds one to the workspace and hands it back, or the one that already has the name", async () => {
    const created = await runTool(createTeamTaskTool, as("2026-12-17T15:00:00Z"), { name: "  Soporte " });

    expect(created).toMatchObject({ ok: true, data: { task: { name: "Soporte" } } });
    expect(await runTool(createTeamTaskTool, as("2026-12-17T15:00:00Z"), { name: "diseño" })).toEqual({
      ok: true,
      data: { task: { id: design, name: "Diseño" } },
    });
    expect(await runTool(listTeamTasksTool, as("2026-12-17T15:00:00Z"))).toMatchObject({
      ok: true,
      data: { teamTasks: [{ name: "Diseño" }, { name: "Soporte" }] },
    });
  });

  it("turns away a name that's empty or too long", () => {
    expect(createTeamTaskTool.input.safeParse({ name: "   " }).success).toBe(false);
    expect(createTeamTaskTool.input.safeParse({ name: "x".repeat(61) }).success).toBe(false);
  });
});
