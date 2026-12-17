import "server-only";

import { z } from "zod";

import { startTimerSchema, taskNameSchema } from "@/features/time/schema";
import { createTask, listTasks } from "@/features/time/tasks";
import { finishTimer, pauseTimer, resumeTimer, startTimer, type TimerResult } from "@/features/time/timer";
import { workedMs } from "@/features/time/worked";
import type { PrismaClient } from "@/generated/prisma/client";
import { agentTool, type AgentContext } from "@/lib/mcp/agent";
import { done, refuse } from "@/lib/mcp/tools";
import { zonedDateKey } from "@/lib/zoned";

// The timer, as an agent drives it: the same rules as the buttons in the app
// (features/time/timer.ts), with the server's clock. Starting and stopping
// need the person's yes, which the agent states in `confirmedByUser`.

const minutes = (ms: number) => Math.floor(ms / 60_000);

const OPEN_ENTRY = {
  id: true,
  description: true,
  startedAt: true,
  endedAt: true,
  pausedAt: true,
  pausedSeconds: true,
  project: { select: { id: true, name: true } },
  task: { select: { id: true, name: true } },
} as const;

function openEntry(db: PrismaClient, userId: string) {
  return db.timeEntry.findFirst({ where: { userId, endedAt: null }, select: OPEN_ENTRY });
}

type OpenEntry = NonNullable<Awaited<ReturnType<typeof openEntry>>>;

function timerView(entry: OpenEntry | null, now: Date) {
  if (!entry) return null;
  return {
    entryId: entry.id,
    state: entry.pausedAt ? "paused" : "running",
    project: entry.project,
    teamTask: entry.task,
    description: entry.description,
    startedAt: entry.startedAt,
    pausedAt: entry.pausedAt,
    workedMinutes: minutes(workedMs(entry, now)),
  };
}

async function currentTimer(context: AgentContext) {
  return timerView(await openEntry(context.db, context.userId), context.now());
}

const TIMER_REFUSALS: Record<Extract<TimerResult, { ok: false }>["reason"], string> = {
  cannotTrack:
    "This person can't log time on that project: it isn't one of theirs, it's archived, or they only observe it. Call whoami to see where they can.",
  unknownTask: "That team task doesn't exist in this workspace. Call list_team_tasks, or create_team_task.",
  conflict: "Another timer started at the same moment, from another device. Call get_timer to see which one runs.",
  nothingPaused: "There's no paused timer to resume.",
};

const refuseTimer = (result: Extract<TimerResult, { ok: false }>) =>
  refuse(result.reason, TIMER_REFUSALS[result.reason]);

const CONFIRMED = z
  .literal(true)
  .describe("True only after the person said yes to this, in this conversation. Never assume it.");

export const whoamiTool = agentTool({
  name: "whoami",
  title: "Who am I",
  description:
    "Who the agent acts as in Tramo, and what it can work with: the person, their workspace, their role, today's date on their clock, the projects they can log time on, the ones they only observe, the team tasks, and the timer if one is open. Call it first.",
  effect: "read",
  input: z.object({}),
  run: async (context) => {
    const now = context.now();
    const [projects, teamTasks, open] = await Promise.all([
      context.db.project.findMany({
        where: {
          workspaceId: context.workspaceId,
          archivedAt: null,
          ...(context.isAdmin ? {} : { members: { some: { userId: context.userId } } }),
        },
        orderBy: { name: "asc" },
        select: { id: true, name: true, members: { where: { userId: context.userId }, select: { role: true } } },
      }),
      listTasks(context.db, context.workspaceId),
      openEntry(context.db, context.userId),
    ]);
    const tracks = (project: (typeof projects)[number]) => project.members.some((member) => member.role === "TRACKER");

    return done({
      you: {
        name: context.name,
        email: context.email,
        timeZone: context.timeZone,
        role: context.isAdmin ? "admin" : "member",
      },
      workspace: { id: context.workspaceId, name: context.workspaceName },
      today: zonedDateKey(now, context.timeZone),
      canLogTimeOn: projects.filter(tracks).map(({ id, name }) => ({ id, name })),
      observes: projects.filter((project) => !tracks(project)).map(({ id, name }) => ({ id, name })),
      teamTasks,
      timer: timerView(open, now),
    });
  },
});

export const getTimerTool = agentTool({
  name: "get_timer",
  title: "Get the timer",
  description: "The person's open timer, running or paused, with the minutes worked so far; null when none is open.",
  effect: "read",
  input: z.object({}),
  run: async (context) => done({ timer: await currentTimer(context) }),
});

export const startTimerTool = agentTool({
  name: "start_timer",
  title: "Start the timer",
  description:
    "Starts the person's timer on a project they can log time on, optionally under a team task, from now. A timer already open on something else is finished first, at its own time. Ask the person before calling it: say the project, the task and the description you'll use.",
  effect: "write",
  input: z.object({
    projectId: z.string().min(1).max(64).describe("A project from whoami's canLogTimeOn."),
    teamTaskId: z.string().max(64).nullish().describe("A team task from list_team_tasks, or none."),
    description: z.string().max(200).default("").describe("What the work is about, in the person's words."),
    confirmedByUser: CONFIRMED,
  }),
  run: async (context, input) => {
    const { projectId, taskId, description } = startTimerSchema.parse({ ...input, taskId: input.teamTaskId });
    const result = await startTimer(context.db, {
      userId: context.userId,
      workspaceId: context.workspaceId,
      projectId,
      taskId,
      description,
      now: context.now(),
    });
    return result.ok ? done({ timer: await currentTimer(context) }) : refuseTimer(result);
  },
});

export const pauseTimerTool = agentTool({
  name: "pause_timer",
  title: "Pause the timer",
  description: "Pauses the running timer. The pause doesn't count as time worked, and the timer stays open.",
  effect: "write",
  input: z.object({}),
  run: async (context) => {
    await pauseTimer(context.db, { userId: context.userId, now: context.now() });
    return done({ timer: await currentTimer(context) });
  },
});

export const resumeTimerTool = agentTool({
  name: "resume_timer",
  title: "Resume the timer",
  description: "Resumes the paused timer, on the same block of work.",
  effect: "write",
  input: z.object({}),
  run: async (context) => {
    const result = await resumeTimer(context.db, {
      userId: context.userId,
      workspaceId: context.workspaceId,
      now: context.now(),
    });
    return result.ok ? done({ timer: await currentTimer(context) }) : refuseTimer(result);
  },
});

export const stopTimerTool = agentTool({
  name: "stop_timer",
  title: "Stop the timer",
  description:
    "Finishes the open timer and saves its block: now if it runs, at the moment it was paused otherwise. Ask the person before calling it, telling them how long it ran.",
  effect: "write",
  input: z.object({ confirmedByUser: CONFIRMED }),
  run: async (context) => {
    const now = context.now();
    const open = await openEntry(context.db, context.userId);
    await finishTimer(context.db, { userId: context.userId, now });
    if (!open) return done({ timer: null, finished: null });

    return done({
      timer: null,
      finished: {
        entryId: open.id,
        project: open.project,
        teamTask: open.task,
        description: open.description,
        startedAt: open.startedAt,
        endedAt: open.pausedAt ?? now,
        workedMinutes: minutes(workedMs(open, now)),
      },
    });
  },
});

export const listTeamTasksTool = agentTool({
  name: "list_team_tasks",
  title: "List team tasks",
  description:
    "The workspace's team tasks: work several people share, like a meeting or support. A block can sit under one, next to its own description.",
  effect: "read",
  input: z.object({}),
  run: async (context) => done({ teamTasks: await listTasks(context.db, context.workspaceId) }),
});

export const createTeamTaskTool = agentTool({
  name: "create_team_task",
  title: "Create a team task",
  description:
    "Adds a team task to the workspace and hands it back. If one already has that name, whatever its case, that one comes back instead.",
  effect: "write",
  input: z.object({ name: taskNameSchema.describe("Up to 60 characters.") }),
  run: async (context, { name }) => {
    const result = await createTask(context.db, {
      actor: { userId: context.userId, isAdmin: context.isAdmin },
      workspaceId: context.workspaceId,
      name,
    });
    return result.ok
      ? done({ task: result.task })
      : refuse("cannotTrack", "Only people who log time, or admins, can add team tasks.");
  },
});

export const timerTools = [
  whoamiTool,
  getTimerTool,
  startTimerTool,
  pauseTimerTool,
  resumeTimerTool,
  stopTimerTool,
  listTeamTasksTool,
  createTeamTaskTool,
];
