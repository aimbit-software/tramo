import { CUSTOM_RANGE, type RangeKey } from "@/features/metrics/range";
import { DEFAULT_METRIC_RANGE, type MetricRange } from "@/lib/metric-views";

// What the filter row decides, apart from how it's drawn, so it can be tested
// on its own: where a view lives in the URL, and what switching projects does
// to its period.

/**
 * The days on show and what chose them. `explicit` tells a period the viewer
 * picked (it's in the URL) from the default the view opened with.
 */
export type Period = { key: RangeKey; from: string; to: string; explicit: boolean };

/** Which blocks count, by their paid mark: only the paid ones, or only the rest. */
export const PAID_FILTERS = ["paid", "unpaid"] as const;
export type PaidFilter = (typeof PAID_FILTERS)[number];

/** The paid filter in the URL, or null for every block: anyone can write anything there. */
export function paidFilterOf(param: string | string[] | undefined): PaidFilter | null {
  return PAID_FILTERS.find((filter) => filter === param) ?? null;
}

/**
 * What the page shows: the days and project of every chart, whose hours
 * (`person`, null for everyone's) and which of them by their paid mark, and
 * the calendar's last month (null for the current one).
 */
export type MetricsView = {
  period: Period;
  project: string | null;
  person?: string | null;
  paid?: PaidFilter | null;
  month?: string | null;
};

/**
 * A view's place in the URL. Only what the viewer picked travels in it: a
 * default period is left out, so it stays a default and each project can open
 * on its own.
 */
export function metricsQuery({ period, project, person, paid, month }: MetricsView): string {
  const params = new URLSearchParams();
  if (period.explicit && period.key === CUSTOM_RANGE) {
    params.set("from", period.from);
    params.set("to", period.to);
  } else if (period.explicit) {
    params.set("range", period.key);
  }
  if (project) params.set("project", project);
  if (person) params.set("person", person);
  if (paid) params.set("paid", paid);
  if (month) params.set("month", month);
  return params.toString();
}

/**
 * The view after switching projects. A period the viewer picked stays with
 * them; otherwise the new project's own takes over (`defaults`, by project
 * id), or the app's when every project shows together.
 */
export function switchProject(
  view: MetricsView,
  project: string | null,
  defaults: Readonly<Record<string, MetricRange>>,
): MetricsView {
  if (view.period.explicit) return { ...view, project };
  const key = (project && defaults[project]) || DEFAULT_METRIC_RANGE;
  return { ...view, period: { ...view.period, key }, project };
}

/**
 * How many filters narrow the view: a period the viewer picked, a project, a
 * person and a paid filter. The calendar's month isn't one: its own arrows
 * move it.
 */
export function activeFilterCount({ period, project, person, paid }: MetricsView): number {
  return [period.explicit, project, person, paid].filter(Boolean).length;
}

/** The view with no filter on: the default period, every project, everyone and every block. */
export function clearFilters(view: MetricsView): MetricsView {
  return {
    period: { ...view.period, key: DEFAULT_METRIC_RANGE, explicit: false },
    project: null,
    person: null,
    paid: null,
    month: view.month,
  };
}
