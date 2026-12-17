import "server-only";

import { z } from "zod";

import { minutesByPerson, minutesByProject, topTasks } from "@/features/metrics/aggregate";
import { visibleProjectsWhere } from "@/lib/access/permissions";
import { MAX_RANGE_DAYS } from "@/lib/date-range";
import { agentTool } from "@/lib/mcp/agent";
import { done } from "@/lib/mcp/tools";
import { isIsoDate, isoDaysBetween, shiftIsoDate, zonedInstant } from "@/lib/zoned";

// The metrics page, as an agent reads it: the same sums (features/metrics/aggregate.ts)
// over the projects the person sees, for a range of days on their clock.

const isoDay = z.string().refine(isIsoDate, { error: "Use YYYY-MM-DD." });

export const metricsTool = agentTool({
  name: "get_metrics",
  title: "Metrics",
  description:
    "Where the time went in a range of days, in the projects the person sees (everyone's hours): the total, what's unpaid, per person, per project and the top tasks. A running timer counts up to now.",
  effect: "read",
  input: z
    .object({
      from: isoDay.describe("First day, YYYY-MM-DD, on the person's clock."),
      to: isoDay.describe("Last day, YYYY-MM-DD. A year at most from `from`."),
      projectId: z.string().min(1).max(64).optional().describe("Just this project; none covers all of them."),
    })
    .refine(({ from, to }) => from <= to && isoDaysBetween(from, to) < MAX_RANGE_DAYS, {
      error: "The days go in order, a year apart at most.",
    }),
  run: async (context, input) => {
    const projects = await context.db.project.findMany({
      where: visibleProjectsWhere(context),
      select: { id: true, name: true },
    });
    const names = new Map(projects.map((project) => [project.id, project.name]));
    const scope = {
      // A project out of sight narrows to nothing rather than reaching it.
      projectIds: input.projectId ? [input.projectId].filter((id) => names.has(id)) : [...names.keys()],
      start: zonedInstant(input.from, 0, context.timeZone),
      end: zonedInstant(shiftIsoDate(input.to, 1), 0, context.timeZone),
      now: context.now(),
    };

    const [byPerson, byProject, tasks] = await Promise.all([
      minutesByPerson(context.db, scope),
      minutesByProject(context.db, scope),
      topTasks(context.db, scope, 10),
    ]);

    return done({
      totalMinutes: byProject.reduce((sum, project) => sum + project.minutes, 0),
      unpaidMinutes: byProject.reduce((sum, project) => sum + project.unpaid, 0),
      byPerson: byPerson.map(({ id, name, minutes, unpaid }) => ({ id, name, minutes, unpaidMinutes: unpaid })),
      byProject: byProject.map(({ projectId, minutes, unpaid, blocks, paidBlocks }) => ({
        id: projectId,
        name: names.get(projectId),
        minutes,
        unpaidMinutes: unpaid,
        blocks,
        paidBlocks,
      })),
      topTasks: tasks.map(({ name, projectId, minutes }) => ({ name, project: names.get(projectId), minutes })),
    });
  },
});

export const metricsTools = [metricsTool];
