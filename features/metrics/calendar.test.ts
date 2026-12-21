import { describe, expect, it } from "vitest";

import {
  calendarDays,
  calendarKeyTarget,
  calendarWindow,
  canMarkPaid,
  monthDays,
  weekRows,
} from "@/features/metrics/calendar";

describe("calendarWindow", () => {
  it("shows last month and this one, and nothing ahead of today", () => {
    expect(calendarWindow(undefined, "2026-12-21")).toEqual({
      months: ["2026-11", "2026-12"],
      from: "2026-11-01",
      to: "2026-12-31",
      previous: "2026-11",
      next: null,
    });
  });

  it("moves back a month at a time from the month in the URL", () => {
    expect(calendarWindow("2026-10", "2026-12-21")).toEqual({
      months: ["2026-09", "2026-10"],
      from: "2026-09-01",
      to: "2026-10-31",
      previous: "2026-09",
      next: "2026-11",
    });
  });

  it("crosses the year", () => {
    expect(calendarWindow(undefined, "2027-01-05").months).toEqual(["2026-12", "2027-01"]);
    expect(calendarWindow("2027-01", "2027-03-02").previous).toBe("2026-12");
  });

  it("ignores a month ahead of today or one that doesn't exist", () => {
    for (const param of ["2027-01", "2026-13", "2026-1", "nope", ["2026-10"]]) {
      expect(calendarWindow(param, "2026-12-21").months).toEqual(["2026-11", "2026-12"]);
    }
  });
});

describe("monthDays", () => {
  it("lays a month on six Monday-first weeks, blank outside it", () => {
    const days = monthDays("2026-12"); // December 1st, 2026 is a Tuesday

    expect(days).toHaveLength(42);
    expect(days[0]).toBeNull();
    expect(days[1]).toBe("2026-12-01");
    expect(days[31]).toBe("2026-12-31");
    expect(days.filter(Boolean)).toHaveLength(31);
  });
});

describe("weekRows", () => {
  it("counts the weeks a month touches, from four to six", () => {
    expect(weekRows("2027-02")).toBe(4); // starts on a Monday, 28 days
    expect(weekRows("2026-12")).toBe(5);
    expect(weekRows("2026-11")).toBe(6); // starts on a Sunday
  });
});

describe("calendarDays", () => {
  const block = (day: string, personId: string, personName: string, minutes: number, paid: boolean) => ({
    day,
    personId,
    personName,
    minutes,
    paid,
  });

  it("adds each day's minutes, what's paid of them, its blocks and who worked", () => {
    expect(
      calendarDays([
        block("2026-12-01", "b", "Beto", 60, true),
        block("2026-12-01", "a", "Ana", 90, false),
        block("2026-12-01", "b", "Beto", 30, false),
        block("2026-12-03", "a", "Ana", 45, true),
      ]),
    ).toEqual({
      "2026-12-01": {
        minutes: 180,
        paid: 60,
        blocks: 3,
        people: [
          { id: "a", name: "Ana" },
          { id: "b", name: "Beto" },
        ],
      },
      "2026-12-03": { minutes: 45, paid: 45, blocks: 1, people: [{ id: "a", name: "Ana" }] },
    });
  });
});

describe("calendarKeyTarget", () => {
  const window = { from: "2026-11-01", to: "2026-12-31" };

  it("moves a day with the side arrows and a week with the others", () => {
    expect(calendarKeyTarget("2026-12-10", "ArrowLeft", window)).toBe("2026-12-09");
    expect(calendarKeyTarget("2026-12-10", "ArrowRight", window)).toBe("2026-12-11");
    expect(calendarKeyTarget("2026-12-10", "ArrowUp", window)).toBe("2026-12-03");
    expect(calendarKeyTarget("2026-12-10", "ArrowDown", window)).toBe("2026-12-17");
  });

  it("crosses from one month to the other", () => {
    expect(calendarKeyTarget("2026-11-30", "ArrowRight", window)).toBe("2026-12-01");
  });

  it("goes to the ends of the week with Home and End", () => {
    // December 10th, 2026 is a Thursday.
    expect(calendarKeyTarget("2026-12-10", "Home", window)).toBe("2026-12-07");
    expect(calendarKeyTarget("2026-12-10", "End", window)).toBe("2026-12-13");
  });

  it("stays inside the two months", () => {
    expect(calendarKeyTarget("2026-11-03", "ArrowUp", window)).toBe("2026-11-01");
    expect(calendarKeyTarget("2026-12-29", "ArrowDown", window)).toBe("2026-12-31");
  });

  it("leaves any other key alone", () => {
    expect(calendarKeyTarget("2026-12-10", "Enter", window)).toBeNull();
  });
});

describe("canMarkPaid", () => {
  const block = { personId: "ana", endedAt: new Date("2026-12-10T13:00:00Z") };
  const running = { personId: "ana", endedAt: null };

  it("lets people mark their own finished blocks", () => {
    expect(canMarkPaid(block, { id: "ana", isAdmin: false })).toBe(true);
  });

  it("keeps somebody else's blocks for admins", () => {
    expect(canMarkPaid(block, { id: "beto", isAdmin: false })).toBe(false);
    expect(canMarkPaid(block, { id: "beto", isAdmin: true })).toBe(true);
  });

  it("never marks the open timer", () => {
    expect(canMarkPaid(running, { id: "ana", isAdmin: true })).toBe(false);
  });
});
