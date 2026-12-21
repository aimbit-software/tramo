import "server-only";

import type { CalendarBlock } from "@/features/metrics/calendar";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";

/**
 * Metrics sums, done in SQL so the database does the work (on Vercel's free
 * plan every millisecond of function CPU comes out of a monthly budget).
 *
 * Shared rules:
 * - a block belongs to the range (and the week) where it STARTED;
 * - a block counts for the time worked in it: its span minus its pauses. A
 *   running one counts up to `now`, a paused one up to its pause (the same
 *   sum as features/time/worked.ts, in SQL);
 * - only the projects in `projectIds` count — the caller passes the ones the
 *   viewer may see (transparency per project);
 * - `personId` narrows them to one person's blocks, and `paid` to the paid
 *   ones or the rest.
 */

export type MetricsScope = {
  projectIds: string[];
  start: Date;
  end: Date;
  now: Date;
  personId?: string | null;
  paid?: "paid" | "unpaid" | null;
};

const worked = (now: Date) => Prisma.sql`GREATEST(0,
  EXTRACT(EPOCH FROM (COALESCE(e."endedAt", e."pausedAt", ${now}) - e."startedAt")) - e."pausedSeconds"
) / 60`;

const minutes = (now: Date) => Prisma.sql`SUM(${worked(now)})::float8`;

const paidMinutes = (now: Date) =>
  Prisma.sql`COALESCE(SUM(${worked(now)}) FILTER (WHERE e."paidAt" IS NOT NULL), 0)::float8`;

const unpaidMinutes = (now: Date) =>
  Prisma.sql`COALESCE(SUM(${worked(now)}) FILTER (WHERE e."paidAt" IS NULL), 0)::float8`;

const where = (scope: MetricsScope) => Prisma.sql`
  e."projectId" = ANY(${scope.projectIds})
  AND e."startedAt" >= ${scope.start}
  AND e."startedAt" < ${scope.end}
  ${scope.personId ? Prisma.sql`AND e."userId" = ${scope.personId}` : Prisma.empty}
  ${
    scope.paid === "paid"
      ? Prisma.sql`AND e."paidAt" IS NOT NULL`
      : scope.paid === "unpaid"
        ? Prisma.sql`AND e."paidAt" IS NULL`
        : Prisma.empty
  }`;

const round = <T extends { minutes: number }>(rows: T[]) =>
  rows.map((row) => ({ ...row, minutes: Math.round(row.minutes) }));

/** Minutes per person, and how many of them nobody has marked as paid, a running block included. */
export async function minutesByPerson(db: PrismaClient, scope: MetricsScope) {
  if (scope.projectIds.length === 0) return [];
  const rows = await db.$queryRaw<{ id: string; name: string; minutes: number; unpaid: number }[]>`
    SELECT e."userId" AS id, u.name AS name,
           ${minutes(scope.now)} AS minutes,
           ${unpaidMinutes(scope.now)} AS unpaid
    FROM "TimeEntry" e JOIN "User" u ON u.id = e."userId"
    WHERE ${where(scope)}
    GROUP BY e."userId", u.name
    ORDER BY minutes DESC, u.name ASC`;
  return round(rows).map((row) => ({ ...row, unpaid: Math.round(row.unpaid) }));
}

/**
 * Minutes per project, how many of them nobody has marked as paid, a running
 * block included, and its blocks: how many there are and how many are paid.
 */
export async function minutesByProject(db: PrismaClient, scope: MetricsScope) {
  if (scope.projectIds.length === 0) return [];
  const rows = await db.$queryRaw<
    { projectId: string; minutes: number; unpaid: number; blocks: number; paidBlocks: number }[]
  >`
    SELECT e."projectId" AS "projectId",
           ${minutes(scope.now)} AS minutes,
           ${unpaidMinutes(scope.now)} AS unpaid,
           COUNT(*)::int AS blocks,
           COUNT(*) FILTER (WHERE e."paidAt" IS NOT NULL)::int AS "paidBlocks"
    FROM "TimeEntry" e
    WHERE ${where(scope)}
    GROUP BY e."projectId"
    ORDER BY minutes DESC`;
  return round(rows).map((row) => ({ ...row, unpaid: Math.round(row.unpaid) }));
}

/**
 * What the time went into, per project. A block under a shared task counts
 * for that task, whatever detail is written next to it; any other block counts
 * for its description, and one with neither is left out. Free text that says
 * the same as a shared task adds up with it.
 */
export async function topTasks(db: PrismaClient, scope: MetricsScope, limit: number) {
  if (scope.projectIds.length === 0) return [];
  return round(
    await db.$queryRaw<{ name: string; projectId: string; minutes: number }[]>`
      SELECT COALESCE(t.name, e.description) AS name, e."projectId" AS "projectId", ${minutes(scope.now)} AS minutes
      FROM "TimeEntry" e LEFT JOIN "Task" t ON t.id = e."taskId"
      WHERE ${where(scope)} AND COALESCE(t.name, e.description) <> ''
      GROUP BY 1, 2
      ORDER BY minutes DESC, 1 ASC
      LIMIT ${limit}`,
  );
}

/**
 * Minutes per project per local day or week, and how many of them are marked
 * as paid. Each bucket is named by its first day (ISO date): a week is its Monday.
 */
export async function minutesByPeriod(
  db: PrismaClient,
  scope: MetricsScope & { timeZone: string; unit: "day" | "week" },
) {
  if (scope.projectIds.length === 0) return [];
  const rows = await db.$queryRaw<{ bucket: string; projectId: string; minutes: number; paid: number }[]>`
    SELECT to_char(date_trunc(${scope.unit}, e."startedAt" AT TIME ZONE ${scope.timeZone}), 'YYYY-MM-DD') AS bucket,
           e."projectId" AS "projectId",
           ${minutes(scope.now)} AS minutes,
           ${paidMinutes(scope.now)} AS paid
    FROM "TimeEntry" e
    WHERE ${where(scope)}
    GROUP BY 1, 2
    ORDER BY 1 ASC, minutes DESC`;
  return round(rows).map((row) => ({ ...row, paid: Math.round(row.paid) }));
}

/**
 * Who has hours in these projects, ever, by name: the people a view can be
 * narrowed to. It goes by the hours, so someone who left still shows.
 */
export function peopleWithHours(db: PrismaClient, projectIds: string[]) {
  if (projectIds.length === 0) return Promise.resolve([]);
  return db.user.findMany({
    where: { timeEntries: { some: { projectId: { in: projectIds } } } },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
}

/**
 * Every block in the scope, named by the local day it started on, in order.
 * One query for the whole calendar: its days and their detail come from it.
 */
export async function calendarBlocks(db: PrismaClient, scope: MetricsScope & { timeZone: string }) {
  if (scope.projectIds.length === 0) return [];
  const rows = await db.$queryRaw<CalendarBlock[]>`
    SELECT e.id,
           to_char(e."startedAt" AT TIME ZONE ${scope.timeZone}, 'YYYY-MM-DD') AS day,
           e."userId" AS "personId", u.name AS "personName",
           e."projectId" AS "projectId", p.name AS "projectName", p.color AS "projectColor",
           t.name AS task, e.description,
           e."startedAt" AS "startedAt", e."endedAt" AS "endedAt",
           ${worked(scope.now)}::float8 AS minutes,
           e."paidAt" IS NOT NULL AS paid
    FROM "TimeEntry" e
      JOIN "User" u ON u.id = e."userId"
      JOIN "Project" p ON p.id = e."projectId"
      LEFT JOIN "Task" t ON t.id = e."taskId"
    WHERE ${where(scope)}
    ORDER BY e."startedAt" ASC, e.id ASC`;
  return round(rows);
}
