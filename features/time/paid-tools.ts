import "server-only";

import { z } from "zod";

import {
  paidDays,
  paidRangePreview,
  payablePeople,
  setEntryPaid,
  setRangePaid,
  type PaidRange,
  type PaidResult,
} from "@/features/time/paid";
import { makesARange } from "@/features/time/schema";
import { agentTool, type AgentContext } from "@/lib/mcp/agent";
import { done, refuse } from "@/lib/mcp/tools";
import { isIsoDate } from "@/lib/zoned";

// What's been paid, as an agent reads and marks it: the same rules as the
// app's paid range (features/time/paid.ts). A member only ever reaches their
// own hours; an admin, the whole team's or one person's.

const id = z.string().min(1).max(64);
const isoDay = z.string().refine(isIsoDate, { error: "Use YYYY-MM-DD." });

const RANGE = {
  from: isoDay.describe("First day, YYYY-MM-DD, on the person's clock."),
  to: isoDay.describe("Last day, YYYY-MM-DD. A year at most from `from`."),
  projectId: id.nullish().describe("Just this project's hours; none covers all of them."),
  personId: id
    .nullish()
    .describe("Admins only: just this person's hours; none covers the whole team. A member always gets their own."),
};
const IN_ORDER = { error: "The days go in order, a year apart at most." };

function rangeOf(context: AgentContext, input: { from: string; to: string; projectId?: string | null; personId?: string | null }): PaidRange {
  return {
    actor: { userId: context.userId, isAdmin: context.isAdmin },
    workspaceId: context.workspaceId,
    timeZone: context.timeZone,
    from: input.from,
    to: input.to,
    projectId: input.projectId ?? null,
    personId: input.personId ?? null,
  };
}

async function summary(context: AgentContext, range: PaidRange) {
  const [preview, days] = await Promise.all([paidRangePreview(context.db, range), paidDays(context.db, range)]);
  return {
    unpaidBlocks: preview.unpaidCount,
    unpaidMinutes: Math.round(preview.unpaidMinutes),
    paidBlocks: preview.paidCount,
    days,
  };
}

export const paidSummaryTool = agentTool({
  name: "get_paid_summary",
  title: "Paid and unpaid hours",
  description:
    "How the finished blocks in a range of days stand: how many are unpaid and how long they add up to, how many are paid, and the same per day. For the blocks themselves, call list_entries with `paid`.",
  effect: "read",
  input: z.object(RANGE).refine(makesARange, IN_ORDER),
  run: async (context, input) => done(await summary(context, rangeOf(context, input))),
});

export const setRangePaidTool = agentTool({
  name: "set_paid_range",
  title: "Mark a range as paid",
  description:
    "Marks every finished block in a range of days as paid, or takes the mark off. Call get_paid_summary first and ask the person, telling them how many blocks and hours it covers.",
  effect: "write",
  input: z
    .object({
      ...RANGE,
      paid: z.boolean().describe("True marks them as paid; false takes the mark off."),
      confirmedByUser: z.literal(true).describe("True only after the person said yes to this range."),
    })
    .refine(makesARange, IN_ORDER),
  run: async (context, input) => {
    const range = rangeOf(context, input);
    await setRangePaid(context.db, { ...range, paid: input.paid, now: context.now() });
    return done(await summary(context, range));
  },
});

const PAID_REFUSALS: Record<Extract<PaidResult, { ok: false }>["reason"], string> = {
  notFound: "There's no such block in this workspace. Call list_entries to find it.",
  forbidden: "That block is someone else's: people mark their own blocks, and only admins mark other people's.",
  running: "That block is the open timer: it can be marked once it's finished.",
};

export const setEntryPaidTool = agentTool({
  name: "set_entry_paid",
  title: "Mark a block as paid",
  description:
    "Marks a finished block as paid, or takes the mark off. People mark their own blocks; admins mark anyone's.",
  effect: "write",
  input: z.object({ entryId: id, paid: z.boolean() }),
  run: async (context, { entryId, paid }) => {
    const result = await setEntryPaid(context.db, {
      actor: { userId: context.userId, isAdmin: context.isAdmin },
      workspaceId: context.workspaceId,
      entryId,
      paid,
      now: context.now(),
    });
    return result.ok ? done({ entryId, paid }) : refuse(result.reason, PAID_REFUSALS[result.reason]);
  },
});

export const payablePeopleTool = agentTool({
  name: "list_payable_people",
  title: "People with hours to pay",
  description: "Admins only: everyone with hours in the workspace, including people who left, for a range to mark.",
  effect: "read",
  input: z.object({}),
  run: async (context) =>
    context.isAdmin
      ? done({ people: await payablePeople(context.db, context.workspaceId) })
      : refuse("adminOnly", "Only an admin sees who has hours to pay. A member's own hours are in get_paid_summary."),
});

export const paidTools = [paidSummaryTool, setRangePaidTool, setEntryPaidTool, payablePeopleTool];
