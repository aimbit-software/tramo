import { isIsoDate, shiftIsoDate } from "@/lib/zoned";

// The metrics calendar: the month before and the one ending the view, side by
// side, day by day. Pure, so the server, the grid and the tests agree.

/** A calendar month, as it travels in the URL: "2026-12". */
export type Month = string;

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The month `by` months away from `month`. */
function shiftMonth(month: Month, by: number): Month {
  const [year = 0, number = 1] = month.split("-").map(Number);
  const index = year * 12 + number - 1 + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** A day's place in its week: 0 is Monday. */
const weekdayOf = (day: string) => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;

/** How many weeks a month touches, Monday first: four to six rows of the grid. */
export function weekRows(month: Month): number {
  const lead = weekdayOf(`${month}-01`);
  const length = Number(lastDay(month).slice(8));
  return Math.ceil((lead + length) / 7);
}

/** The last day of a month: the day before the next one starts. */
const lastDay = (month: Month) => shiftIsoDate(`${shiftMonth(month, 1)}-01`, -1);

export type CalendarWindow = {
  /** The two months on show, the earlier first. */
  months: [Month, Month];
  /** Their first and last calendar day, both included. */
  from: string;
  to: string;
  /** What the arrows lead to: the later month of the window a month back, or ahead (null at today's). */
  previous: Month;
  next: Month | null;
};

/**
 * The months the calendar shows: the one in the URL and the one before it.
 * Without a month, or with one that doesn't exist or lies ahead of today, it's
 * this month and the last, where a closing period usually falls.
 */
export function calendarWindow(param: string | string[] | undefined, today: string): CalendarWindow {
  const current = today.slice(0, 7);
  const last = typeof param === "string" && MONTH.test(param) && param <= current ? param : current;
  const first = shiftMonth(last, -1);
  return {
    months: [first, last],
    from: `${first}-01`,
    to: lastDay(last),
    previous: first,
    next: last < current ? shiftMonth(last, 1) : null,
  };
}

/**
 * A month on six Monday-first weeks, always 42 cells so two months line up:
 * each day of the month, and null where the weeks reach into the months around.
 */
export function monthDays(month: Month): (string | null)[] {
  const first = `${month}-01`;
  if (!isIsoDate(first)) return [];
  const weekday = weekdayOf(first);
  return Array.from({ length: 42 }, (_, index) => {
    const day = shiftIsoDate(first, index - weekday);
    return day.startsWith(month) ? day : null;
  });
}

/** One block as the calendar shows it: its local day, who, where, on what, and for how long. */
export type CalendarBlock = {
  id: string;
  day: string;
  personId: string;
  personName: string;
  projectId: string;
  projectName: string;
  projectColor: string;
  task: string | null;
  description: string;
  startedAt: Date;
  endedAt: Date | null;
  minutes: number;
  paid: boolean;
};

type DayBlock = Pick<CalendarBlock, "day" | "personId" | "personName" | "minutes" | "paid">;

/**
 * Whether the viewer may mark a block as paid, or take the mark off: their own
 * finished blocks, and anyone's for an admin. The server decides it again.
 */
export function canMarkPaid(
  block: Pick<CalendarBlock, "personId" | "endedAt">,
  viewer: { id: string; isAdmin: boolean },
): boolean {
  return block.endedAt !== null && (viewer.isAdmin || block.personId === viewer.id);
}

export type CalendarDay = { minutes: number; paid: number; blocks: number; people: { id: string; name: string }[] };

/** Each day with blocks: its minutes, how many of them are paid, its blocks, and who worked, by name. */
export function calendarDays(blocks: DayBlock[]): Record<string, CalendarDay> {
  const days: Record<string, CalendarDay> = {};
  for (const block of blocks) {
    const day = (days[block.day] ??= { minutes: 0, paid: 0, blocks: 0, people: [] });
    day.minutes += block.minutes;
    if (block.paid) day.paid += block.minutes;
    day.blocks += 1;
    if (!day.people.some((person) => person.id === block.personId)) {
      day.people.push({ id: block.personId, name: block.personName });
    }
  }
  for (const day of Object.values(days)) day.people.sort((a, b) => a.name.localeCompare(b.name));
  return days;
}

/**
 * Where a key takes the focus in the calendar (WAI-ARIA APG grid): the side
 * arrows move a day, the others a week, Home and End go to the ends of the
 * week. It never leaves the two months on show. Null for any other key, so
 * the caller leaves the event alone.
 */
export function calendarKeyTarget(day: string, key: string, window: { from: string; to: string }): string | null {
  const moves: Record<string, number> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -7,
    ArrowDown: 7,
    Home: -weekdayOf(day),
    End: 6 - weekdayOf(day),
  };
  const by = moves[key];
  if (by === undefined) return null;
  const target = shiftIsoDate(day, by);
  return target < window.from ? window.from : target > window.to ? window.to : target;
}
