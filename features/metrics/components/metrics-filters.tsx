"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useOptimistic, useTransition, type ReactNode } from "react";

import { DateRangeField } from "@/components/common/date-range-field";
import { Dropdown } from "@/components/common/dropdown";
import { RadioGroup } from "@/components/common/radio-group";
import { announceNavigation } from "@/components/global/navigation-progress";
import {
  metricsQuery,
  PAID_FILTERS,
  switchProject,
  type MetricsView,
  type PaidFilter,
  type Period,
} from "@/features/metrics/filters";
import { CUSTOM_RANGE, MAX_RANGE_DAYS, METRIC_RANGES, type MetricRange } from "@/features/metrics/range";

type MetricsFiltersProps = {
  period: Period;
  project: string | null;
  projects: { id: string; name: string; color: string; archived: boolean; defaultRange: MetricRange }[];
  /** Who the view can be narrowed to, and who it is narrowed to (null for everyone). */
  people: { id: string; name: string }[];
  person: string | null;
  /** Only paid blocks, only the rest, or every block (null). */
  paid: PaidFilter | null;
  /** The calendar's last month, kept as the other filters change. */
  month: string | null;
  /** Today on the viewer's calendar: the last day the calendar offers. */
  today: string;
  /** What else the page offers on these days, next to them. */
  actions?: ReactNode;
};

const ALL = "all";
// Every block, or only the paid ones, or only the rest.
const PAID_OPTIONS = [ALL, ...PAID_FILTERS] as const;

/**
 * The one filter row: every chart below re-renders against the same days and
 * project (dataviz rule: never per-chart filters). Filters live in the URL, so
 * a view can be shared and survives a reload.
 *
 * The days come from a preset or from the calendar, one or the other: picking
 * a range leaves no preset checked, and a preset takes the calendar's range
 * away. Until the viewer picks either, each project opens on the period its
 * admin set for it, so switching projects switches the period too.
 *
 * A pick shows at once (optimistic) and starts the top progress bar, even
 * though the charts arrive with the next server render.
 */
export function MetricsFilters({
  period,
  project,
  projects,
  people,
  person,
  paid,
  month,
  today,
  actions,
}: MetricsFiltersProps) {
  const t = useTranslations("metrics.filters");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic<MetricsView>({ period, project, person, paid, month });
  const picked = shown.period.key === CUSTOM_RANGE;

  function go(target: MetricsView) {
    const query = metricsQuery(target);
    announceNavigation();
    startTransition(() => {
      setShown(target);
      router.push(query ? `/metrics?${query}` : "/metrics");
    });
  }

  // A period picked here is the viewer's own from then on.
  const pick = (next: Omit<Period, "explicit">) => go({ ...shown, period: { ...next, explicit: true } });
  const defaults = Object.fromEntries(projects.map((item) => [item.id, item.defaultRange]));
  const segmented = (checked: boolean) =>
    `rounded-[6px] px-3 py-1.5 font-display text-sm transition-colors duration-150 ease-signature motion-reduce:transition-none ${
      checked ? "bg-tile text-ink" : "text-ink-muted hover:text-ink"
    }`;

  return (
    <div
      aria-busy={pending}
      data-tour="metrics-filters"
      className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between"
    >
      <div className="flex flex-wrap items-center gap-2">
        <RadioGroup
          label={t("range")}
          value={shown.period.key === CUSTOM_RANGE ? null : shown.period.key}
          options={METRIC_RANGES.map((value) => ({ value, label: t(`ranges.${value}`) }))}
          // The preset's own days arrive with the next render; until then the
          // calendar would open on the ones on show, which is close enough.
          onChange={(key) => pick({ ...shown.period, key })}
          className="inline-flex w-fit gap-1 rounded-tile bg-surface p-1"
          optionClassName={segmented}
          renderOption={(option) => option.label}
        />
        <DateRangeField
          data-tour="metrics-dates"
          label={t("dates")}
          placeholder={t("pickDates")}
          picked={picked}
          value={{ from: shown.period.from, to: shown.period.to }}
          max={today}
          maxDays={MAX_RANGE_DAYS}
          onChange={(range) => pick({ key: CUSTOM_RANGE, ...range })}
        />
        {actions}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <RadioGroup
          label={t("paid")}
          value={shown.paid ?? ALL}
          options={PAID_OPTIONS.map((value) => ({ value, label: t(`paidOptions.${value}`) }))}
          onChange={(value) => go({ ...shown, paid: value === ALL ? null : value })}
          className="inline-flex w-fit gap-1 rounded-tile bg-surface p-1"
          optionClassName={segmented}
          renderOption={(option) => option.label}
        />
        <Dropdown
          label={t("person")}
          value={shown.person ?? ALL}
          onChange={(value) => go({ ...shown, person: value === ALL ? null : value })}
          options={[{ value: ALL, label: t("everyone") }, ...people.map((item) => ({ value: item.id, label: item.name }))]}
          className="sm:w-52"
        />
      <Dropdown
        label={t("project")}
        value={shown.project ?? ALL}
        onChange={(value) => go(switchProject(shown, value === ALL ? null : value, defaults))}
        options={[
          { value: ALL, label: t("allProjects") },
          ...projects.map((item) => ({
            value: item.id,
            label: item.archived ? t("archived", { name: item.name }) : item.name,
            icon: (
              <span
                aria-hidden
                className="size-2.5 flex-none rounded-full"
                style={{ backgroundColor: `var(--color-project-${item.color})` }}
              />
            ),
          })),
        ]}
        className="sm:w-56"
      />
      </div>
    </div>
  );
}
