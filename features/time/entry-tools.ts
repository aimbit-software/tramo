import "server-only";

import { z } from "zod";

import { createManualEntry, deleteEntry, updateEntry, type EntryResult } from "@/features/time/entries";
import { loadHistory } from "@/features/time/history";
import { buildInterval } from "@/features/time/interval";
import { startTimerSchema } from "@/features/time/schema";
import { listTasks } from "@/features/time/tasks";
import { workedMs } from "@/features/time/worked";
import { agentTool, type AgentContext } from "@/lib/mcp/agent";
import { done, refuse } from "@/lib/mcp/tools";
import { isIsoDate } from "@/lib/zoned";

// Blocks of time, as an agent reads and writes them: the same rules as the
// app's dialogs (features/time/entries.ts) and its history tab
// (features/time/history.ts), on the person's clock.

const id = z.string().min(1).max(64);
const isoDay = z.string().refine(isIsoDate, { error: "Use YYYY-MM-DD." });
const clock = z.string().max(16);
const tidyDescription = (description: string) => startTimerSchema.shape.description.parse(description);

type Block = {
  id: string;
  description: string;
  startedAt: Date;
  endedAt: Date | null;
  pausedAt: Date | null;
  pausedSeconds: number;
  paidAt: Date | null;
  source: string;
  person: { id: string; name: string };
  project: { id: string; name: string };
  teamTask: { id: string; name: string } | null;
};

function blockView(block: Block, now: Date) {
  return {
    id: block.id,
    person: block.person,
    project: block.project,
    teamTask: block.teamTask,
    description: block.description,
    startedAt: block.startedAt,
    endedAt: block.endedAt,
    workedMinutes: Math.round(workedMs(block, now) / 60_000),
    paid: block.paidAt !== null,
    paidAt: block.paidAt,
    source: block.source === "TIMER" ? "timer" : "manual",
  };
}

async function readBlock(context: AgentContext, entryId: string) {
  const entry = await context.db.timeEntry.findFirst({
    where: { id: entryId, project: { workspaceId: context.workspaceId } },
    select: {
      id: true,
      description: true,
      startedAt: true,
      endedAt: true,
      pausedAt: true,
      pausedSeconds: true,
      paidAt: true,
      source: true,
      user: { select: { id: true, name: true } },
      project: { select: { id: true, name: true } },
      task: { select: { id: true, name: true } },
    },
  });
  return entry && blockView({ ...entry, person: entry.user, teamTask: entry.task }, context.now());
}

const ENTRY_REFUSALS: Record<Extract<EntryResult, { ok: false }>["reason"], string> = {
  notFound: "There's no such block in this workspace. Call list_entries to find it.",
  forbidden: "That block is someone else's: only its owner or an admin can change it.",
  cannotTrack:
    "This person can't log time on that project: it isn't one of theirs, it's archived, or they only observe it. Call whoami to see where they can.",
  unknownTask: "That team task doesn't exist in this workspace. Call list_team_tasks, or create_team_task.",
  overlap: "It would overlap another of the person's blocks. Call list_entries for that day to see it.",
  running: "That block is the open timer: use the timer tools on it.",
  pausesTooLong: "The new times leave no time worked once the block's pauses are taken out.",
};

const refuseEntry = (result: Extract<EntryResult, { ok: false }>) =>
  refuse(result.reason, ENTRY_REFUSALS[result.reason]);

/** A day and two times on the person's clock, as the app's dialog takes them. */
function interval(context: AgentContext, times: { day: string; start: string; end: string }) {
  const built = buildInterval({ date: times.day, ...times, timeZone: context.timeZone, now: context.now() });
  if (built.ok) return built;
  const problems = Object.entries(built.errors).map(([field, error]) => `${field === "date" ? "day" : field}: ${error}`);
  return refuse(
    "invalidTimes",
    `Check the times (${problems.join(", ")}). Times are HH:mm on the person's clock (${context.timeZone}); the end can be a duration like 1h30, a block lasts a day at most, and it can't end in the future.`,
  );
}

const TIMES = {
  day: isoDay.describe("The day it started, YYYY-MM-DD, on the person's clock."),
  start: clock.describe("When it started, HH:mm."),
  end: clock.describe("When it ended, HH:mm (past midnight is fine), or how long it lasted, like 1h30 or 45m."),
};

export const logTimeTool = agentTool({
  name: "log_time",
  title: "Log time",
  description:
    "Adds a finished block of work the person did without the timer, on a project they can log time on. Times are on the person's clock.",
  effect: "write",
  input: z.object({
    projectId: id.describe("A project from whoami's canLogTimeOn."),
    teamTaskId: id.nullish().describe("A team task from list_team_tasks, or none."),
    description: z.string().max(200).default("").describe("What the work was about."),
    ...TIMES,
  }),
  run: async (context, input) => {
    const times = interval(context, input);
    if (!times.ok) return times;

    const result = await createManualEntry(context.db, {
      actor: { userId: context.userId, isAdmin: context.isAdmin },
      workspaceId: context.workspaceId,
      projectId: input.projectId,
      taskId: input.teamTaskId ?? null,
      description: tidyDescription(input.description),
      startedAt: times.startedAt,
      endedAt: times.endedAt,
    });
    return result.ok ? done({ entry: await readBlock(context, result.entryId) }) : refuseEntry(result);
  },
});

export const listEntriesTool = agentTool({
  name: "list_entries",
  title: "List blocks",
  description:
    "Finished blocks of time in the projects the person can see, everyone's, newest first, 25 at a time, with the totals of everything that matches. Filters combine: a person, a project, a team task, a range of days (both ends), text in the description, and whether they're paid. Use it for what's unpaid, what was paid, or a person's hours in a period.",
  effect: "read",
  input: z.object({
    personId: id.optional().describe("Someone from the people this returns."),
    projectId: id.optional(),
    teamTaskId: id.optional(),
    from: isoDay.optional().describe("First day, YYYY-MM-DD, with `to`."),
    to: isoDay.optional().describe("Last day, YYYY-MM-DD, with `from`."),
    text: z.string().max(200).optional().describe("Words in the description, case and accents aside."),
    paid: z.enum(["paid", "unpaid"]).optional(),
    cursor: id.optional().describe("nextCursor from the previous call, for the next 25."),
  }),
  run: async (context, input) => {
    const now = context.now();
    const history = await loadHistory(context.db, {
      workspaceId: context.workspaceId,
      userId: context.userId,
      isAdmin: context.isAdmin,
      timeZone: context.timeZone,
      tasks: await listTasks(context.db, context.workspaceId),
      params: {
        person: input.personId,
        project: input.projectId,
        task: input.teamTaskId,
        from: input.from,
        to: input.to,
        q: input.text,
        paid: input.paid && (input.paid === "paid" ? "yes" : "no"),
        after: input.cursor,
      },
    });
    if (!history) return done({ entries: [], blocks: 0, workedMinutes: 0, nextCursor: null, people: [], filters: null });

    const { person, project, task, from, to, text, paid } = history.filters;
    return done({
      entries: history.entries.map((entry) =>
        blockView(
          {
            ...entry,
            person: entry.user,
            project: { id: entry.projectId, name: entry.project.name },
            teamTask: entry.taskId && entry.task ? { id: entry.taskId, name: entry.task.name } : null,
          },
          now,
        ),
      ),
      blocks: history.blocks,
      workedMinutes: Math.round(history.minutes),
      nextCursor: history.nextCursor,
      people: history.people,
      // What was applied: a filter that names something out of reach is dropped.
      filters: { personId: person, projectId: project, teamTaskId: task, from, to, text, paid },
    });
  },
});

export const updateEntryTool = agentTool({
  name: "update_entry",
  title: "Edit a block",
  description:
    "Changes a finished block: its project, team task, description, or times. Whatever is left out stays as it is. Only its owner, or an admin, can edit it; new times take its paid mark off.",
  effect: "write",
  input: z
    .object({
      entryId: id,
      projectId: id.optional(),
      teamTaskId: id.nullish().describe("A team task, or null to take the block off its team task."),
      description: z.string().max(200).optional(),
      day: TIMES.day.optional(),
      start: TIMES.start.optional(),
      end: TIMES.end.optional(),
    })
    .refine((input) => [input.day, input.start, input.end].every((value) => value === undefined) || (input.day && input.start && input.end), {
      error: "Give the day, start and end together, or none of them.",
    }),
  run: async (context, input) => {
    const stored = await context.db.timeEntry.findFirst({
      where: { id: input.entryId, project: { workspaceId: context.workspaceId } },
      select: { projectId: true, description: true, startedAt: true, endedAt: true },
    });
    if (!stored) return refuseEntry({ ok: false, reason: "notFound" });
    if (!stored.endedAt) return refuseEntry({ ok: false, reason: "running" });

    let times = { startedAt: stored.startedAt, endedAt: stored.endedAt, keepTimes: true };
    if (input.day && input.start && input.end) {
      const built = interval(context, { day: input.day, start: input.start, end: input.end });
      if (!built.ok) return built;
      times = { startedAt: built.startedAt, endedAt: built.endedAt, keepTimes: false };
    }

    const result = await updateEntry(context.db, {
      actor: { userId: context.userId, isAdmin: context.isAdmin },
      workspaceId: context.workspaceId,
      entryId: input.entryId,
      projectId: input.projectId ?? stored.projectId,
      // Left out: the block keeps its team task.
      taskId: input.teamTaskId === undefined ? undefined : input.teamTaskId,
      description: input.description === undefined ? stored.description : tidyDescription(input.description),
      ...times,
    });
    return result.ok ? done({ entry: await readBlock(context, input.entryId) }) : refuseEntry(result);
  },
});

export const deleteEntryTool = agentTool({
  name: "delete_entry",
  title: "Delete a block",
  description:
    "Deletes a block for good. Only its owner, or an admin, can. Ask the person first, saying which block it is.",
  effect: "destructive",
  input: z.object({
    entryId: id,
    confirmedByUser: z.literal(true).describe("True only after the person said yes to deleting this block."),
  }),
  run: async (context, { entryId }) => {
    const result = await deleteEntry(context.db, {
      actor: { userId: context.userId, isAdmin: context.isAdmin },
      workspaceId: context.workspaceId,
      entryId,
    });
    return result.ok ? done({ deleted: entryId }) : refuseEntry(result);
  },
});

export const entryTools = [logTimeTool, listEntriesTool, updateEntryTool, deleteEntryTool];
