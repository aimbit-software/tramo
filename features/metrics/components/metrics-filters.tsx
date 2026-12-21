"use client";

import { SlidersHorizontal } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition, type ReactNode } from "react";

import { DateRangeField } from "@/components/common/date-range-field";
import { Dropdown } from "@/components/common/dropdown";
import { FIELD_LABEL } from "@/components/common/field";
import { Modal } from "@/components/common/modal";
import { RadioGroup } from "@/components/common/radio-group";
import { announceNavigation } from "@/components/global/navigation-progress";
import {
  activeFilterCount,
  clearFilters,
  metricsQuery,
  PAID_FILTERS,
  switchProject,
  type MetricsView,
  type PaidFilter,
  type Period,
} from "@/features/metrics/filters";
import { CUSTOM_RANGE, MAX_RANGE_DAYS, METRIC_RANGES, type MetricRange } from "@/features/metrics/range";

type Project = {
  id: string;
  name: string;
  color: string;
  archived: boolean;
  defaultRange: MetricRange;
};
type Person = { id: string; name: string };

type MetricsFiltersProps = {
  /** The page's title, drawn at the start of the row. */
  heading: ReactNode;
  period: Period;
  project: string | null;
  projects: Project[];
  /** Who the view can be narrowed to, and who it is narrowed to (null for everyone). */
  people: Person[];
  person: string | null;
  /** Only paid blocks, only the rest, or every block (null). */
  paid: PaidFilter | null;
  /** The calendar's last month, kept as the filters change. */
  month: string | null;
  /** Today on the viewer's calendar: the last day the calendar offers. */
  today: string;
  /** What else the page offers on these days, next to the filters. */
  actions?: ReactNode;
};

const ALL = "all";
// Every block, or only the paid ones, or only the rest.
const PAID_OPTIONS = [ALL, ...PAID_FILTERS] as const;

const BUTTON =
  "rounded-tile px-4 py-2.5 font-display text-sm transition-colors duration-150 ease-signature motion-reduce:transition-none";

/**
 * The page's header: its title, what the view shows in one line, and the
 * filters behind one button. Every chart below re-renders against the same
 * filters (dataviz rule: never per-chart filters), which live in the URL so a
 * view can be shared and survives a reload.
 *
 * The filters open in a dialog and apply together, with "Aplicar": picking a
 * period, a project, a person and a paid filter is one decision, not four page
 * loads. The applied view shows at once (optimistic) and starts the top
 * progress bar while the charts arrive with the next server render.
 */
export function MetricsFilters({
  heading,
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
  const format = useFormatter();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic<MetricsView>({
    period,
    project,
    person,
    paid,
    month,
  });
  const count = activeFilterCount(shown);

  function apply(target: MetricsView) {
    setOpen(false);
    const query = metricsQuery(target);
    announceNavigation();
    startTransition(() => {
      setShown(target);
      router.push(query ? `/metrics?${query}` : "/metrics");
    });
  }

  // The days as dates, whatever chose them: a preset's name doesn't say which weeks.
  const day = (iso: string) => new Date(`${iso}T12:00:00Z`);
  const summary = [
    format.dateTimeRange(day(shown.period.from), day(shown.period.to), {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    }),
    projects.find((item) => item.id === shown.project)?.name ?? t("allProjects"),
    people.find((item) => item.id === shown.person)?.name ?? t("everyone"),
    ...(shown.paid ? [t(`paidOptions.${shown.paid}`)] : []),
  ].join(" · ");

  return (
    <div
      aria-busy={pending}
      data-tour="metrics-filters"
      className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3"
    >
      <div className="flex min-w-0 flex-col gap-1">
        {heading}
        <p className="digits truncate text-sm text-ink-muted">{summary}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-tour="metrics-dates"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          className="inline-flex h-10 items-center gap-2 rounded-tile bg-surface px-3 font-display text-sm text-ink-muted transition-colors duration-150 ease-signature hover:text-ink motion-reduce:transition-none"
        >
          <SlidersHorizontal className="icon size-4 flex-none" aria-hidden />
          {t("open")}
          {count > 0 && (
            <span className="digits flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-[11px] font-medium text-on-accent">
              {count}
              <span className="sr-only">{` ${t("active", { count })}`}</span>
            </span>
          )}
        </button>
        {actions}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title={t("title")}>
        {/* Mounted per opening: each one starts from the view on show. */}
        {open && (
          <FiltersForm
            initial={shown}
            projects={projects}
            people={people}
            today={today}
            onApply={apply}
            onCancel={() => setOpen(false)}
          />
        )}
      </Modal>
    </div>
  );
}

type FiltersFormProps = {
  initial: MetricsView;
  projects: Project[];
  people: Person[];
  today: string;
  onApply: (view: MetricsView) => void;
  onCancel: () => void;
};

/**
 * The filters as a draft: nothing changes on the page until "Aplicar".
 *
 * The days come from a preset or from the calendar, one or the other: picking
 * a range leaves no preset checked, and a preset takes the calendar's range
 * away. Until the viewer picks either, each project opens on the period its
 * admin set for it, so switching projects switches the period too.
 */
function FiltersForm({ initial, projects, people, today, onApply, onCancel }: FiltersFormProps) {
  const t = useTranslations("metrics.filters");
  const [draft, setDraft] = useState(initial);
  const defaults = Object.fromEntries(projects.map((item) => [item.id, item.defaultRange]));

  // A period picked here is the viewer's own from then on.
  const pick = (next: Omit<Period, "explicit">) =>
    setDraft((view) => ({ ...view, period: { ...next, explicit: true } }));
  const segmented = (checked: boolean) =>
    `rounded-[6px] px-3 py-1.5 font-display text-sm transition-colors duration-150 ease-signature motion-reduce:transition-none ${
      checked ? "bg-tile text-ink" : "text-ink-muted hover:text-ink"
    }`;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <span className={FIELD_LABEL}>{t("range")}</span>
        <RadioGroup
          label={t("range")}
          value={draft.period.key === CUSTOM_RANGE ? null : draft.period.key}
          options={METRIC_RANGES.map((value) => ({
            value,
            label: t(`ranges.${value}`),
          }))}
          // The preset's own days arrive with the next render; until then the
          // calendar would open on the ones on show, which is close enough.
          onChange={(key) => pick({ ...draft.period, key })}
          className="inline-flex w-fit gap-1 rounded-tile bg-raised p-1"
          optionClassName={segmented}
          renderOption={(option) => option.label}
        />
        <DateRangeField
          label={t("dates")}
          placeholder={t("pickDates")}
          picked={draft.period.key === CUSTOM_RANGE}
          value={{ from: draft.period.from, to: draft.period.to }}
          max={today}
          maxDays={MAX_RANGE_DAYS}
          onChange={(range) => pick({ key: CUSTOM_RANGE, ...range })}
        />
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <span className={FIELD_LABEL}>{t("project")}</span>
          <Dropdown
            label={t("project")}
            value={draft.project ?? ALL}
            onChange={(value) => setDraft((view) => switchProject(view, value === ALL ? null : value, defaults))}
            options={[
              { value: ALL, label: t("allProjects") },
              ...projects.map((item) => ({
                value: item.id,
                label: item.archived ? t("archived", { name: item.name }) : item.name,
                icon: (
                  <span
                    aria-hidden
                    className="size-2.5 flex-none rounded-full"
                    style={{
                      backgroundColor: `var(--color-project-${item.color})`,
                    }}
                  />
                ),
              })),
            ]}
          />
        </div>
        <div className="flex flex-col gap-2">
          <span className={FIELD_LABEL}>{t("person")}</span>
          <Dropdown
            label={t("person")}
            value={draft.person ?? ALL}
            onChange={(value) =>
              setDraft((view) => ({
                ...view,
                person: value === ALL ? null : value,
              }))
            }
            options={[
              { value: ALL, label: t("everyone") },
              ...people.map((item) => ({ value: item.id, label: item.name })),
            ]}
          />
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className={FIELD_LABEL}>{t("paid")}</span>
        <RadioGroup
          label={t("paid")}
          value={draft.paid ?? ALL}
          options={PAID_OPTIONS.map((value) => ({
            value,
            label: t(`paidOptions.${value}`),
          }))}
          onChange={(value) =>
            setDraft((view) => ({
              ...view,
              paid: value === ALL ? null : value,
            }))
          }
          className="inline-flex w-fit gap-1 rounded-tile bg-raised p-1"
          optionClassName={segmented}
          renderOption={(option) => option.label}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={() => setDraft(clearFilters)}
          disabled={activeFilterCount(draft) === 0}
          className={`${BUTTON} -ml-4 text-ink-muted hover:text-ink disabled:pointer-events-none disabled:opacity-40`}
        >
          {t("clear")}
        </button>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className={`${BUTTON} text-ink-muted hover:bg-raised hover:text-ink`}
          >
            {t("cancel")}
          </button>
          <button
            type="button"
            onClick={() => onApply(draft)}
            className={`${BUTTON} bg-accent font-medium text-on-accent hover:opacity-90`}
          >
            {t("apply")}
          </button>
        </div>
      </div>
    </div>
  );
}
