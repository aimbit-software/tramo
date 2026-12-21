import { describe, expect, it } from "vitest";

import {
  activeFilterCount,
  clearFilters,
  metricsQuery,
  paidFilterOf,
  switchProject,
  type MetricsView,
} from "@/features/metrics/filters";

const days = { from: "2026-09-01", to: "2026-09-30" };
const view = (key: MetricsView["period"]["key"], explicit: boolean, project: string | null = null): MetricsView => ({
  period: { key, ...days, explicit },
  project,
});

describe("metricsQuery", () => {
  it("carries a period the viewer picked: a preset by name, days by their dates", () => {
    expect(metricsQuery(view("12w", true))).toBe("range=12w");
    expect(metricsQuery(view("custom", true))).toBe("from=2026-09-01&to=2026-09-30");
  });

  it("leaves a default period out, so it stays a default", () => {
    expect(metricsQuery(view("4w", false))).toBe("");
    expect(metricsQuery(view("week", false, "p1"))).toBe("project=p1");
  });

  it("adds the person, the paid filter and the calendar's month after the project", () => {
    expect(metricsQuery({ ...view("week", true, "p1"), person: "u1", paid: "unpaid", month: "2026-10" })).toBe(
      "range=week&project=p1&person=u1&paid=unpaid&month=2026-10",
    );
    expect(metricsQuery({ ...view("4w", false), person: null, paid: null, month: null })).toBe("");
  });

  it("adds the project after the period", () => {
    expect(metricsQuery(view("week", true, "p1"))).toBe("range=week&project=p1");
    expect(metricsQuery(view("custom", true, "p1"))).toBe("from=2026-09-01&to=2026-09-30&project=p1");
  });
});

describe("switchProject", () => {
  const defaults = { p1: "week", p2: "12w" } as const;

  it("opens the new project on its own period when the viewer hasn't picked one", () => {
    expect(switchProject(view("4w", false), "p1", defaults)).toEqual(view("week", false, "p1"));
    expect(switchProject(view("week", false, "p1"), "p2", defaults)).toEqual(view("12w", false, "p2"));
  });

  it("goes back to four weeks for every project together", () => {
    expect(switchProject(view("week", false, "p1"), null, defaults)).toEqual(view("4w", false, null));
  });

  it("keeps a period the viewer picked, whatever the project", () => {
    expect(switchProject(view("12w", true), "p1", defaults)).toEqual(view("12w", true, "p1"));
    expect(switchProject(view("custom", true, "p1"), null, defaults)).toEqual(view("custom", true, null));
  });

  it("keeps the person, the paid filter and the calendar's month", () => {
    const filtered = { ...view("12w", true), person: "u1", paid: "paid" as const, month: "2026-10" };
    expect(switchProject(filtered, "p1", defaults)).toEqual({ ...filtered, project: "p1" });
  });

  it("keeps them too when the new project brings its own period", () => {
    const filtered = { ...view("4w", false), person: "u1", paid: "unpaid" as const, month: "2026-10" };
    expect(switchProject(filtered, "p1", defaults)).toEqual({
      ...filtered,
      period: { ...filtered.period, key: "week" },
      project: "p1",
    });
  });

  it("falls back to four weeks for a project it doesn't know", () => {
    expect(switchProject(view("week", false, "p1"), "p9", defaults)).toEqual(view("4w", false, "p9"));
  });
});

describe("activeFilterCount", () => {
  it("is zero for the view the page opens with", () => {
    expect(activeFilterCount(view("4w", false))).toBe(0);
  });

  it("counts a picked period, a project, a person and a paid filter", () => {
    expect(activeFilterCount({ ...view("12w", true, "p1"), person: "u1", paid: "paid" })).toBe(4);
    expect(activeFilterCount(view("custom", true))).toBe(1);
  });

  it("leaves the calendar's month out: the calendar's arrows move it, not the filters", () => {
    expect(activeFilterCount({ ...view("4w", false), month: "2026-10" })).toBe(0);
  });
});

describe("clearFilters", () => {
  it("goes back to the default period, every project, everyone and every block", () => {
    const filtered = { ...view("custom", true, "p1"), person: "u1", paid: "paid" as const };

    expect(clearFilters(filtered)).toEqual({
      period: { key: "4w", ...days, explicit: false },
      project: null,
      person: null,
      paid: null,
      month: undefined,
    });
  });

  it("keeps the calendar on the months it shows", () => {
    expect(clearFilters({ ...view("12w", true), month: "2026-10" }).month).toBe("2026-10");
  });
});

describe("paidFilterOf", () => {
  it("reads paid or unpaid from the URL, and anything else as no filter", () => {
    expect(paidFilterOf("paid")).toBe("paid");
    expect(paidFilterOf("unpaid")).toBe("unpaid");
    for (const param of [undefined, "", "all", "PAID", ["paid"]]) expect(paidFilterOf(param)).toBeNull();
  });
});
