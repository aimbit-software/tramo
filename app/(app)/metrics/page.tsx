import type { Route } from "next";
import { Fragment, type ReactNode } from "react";
import { getFormatter, getTranslations } from "next-intl/server";

import { RefreshOnFocus } from "@/components/common/refresh-on-focus";
import { BarTable } from "@/features/metrics/components/bar-table";
import { MetricsCalendar } from "@/features/metrics/components/metrics-calendar";
import { MetricsFilters } from "@/features/metrics/components/metrics-filters";
import { PaidMeter } from "@/features/metrics/components/paid-meter";
import { PeriodStack } from "@/features/metrics/components/period-stack";
import { metricsQuery, type MetricsView } from "@/features/metrics/filters";
import { getMetrics } from "@/features/metrics/queries";
import { AddEntryOnDay } from "@/features/time/components/entry-buttons";
import { PaidRange } from "@/features/time/components/paid-range";
import { setEntryPaidAction } from "@/features/time/paid-actions";
import { getEntryFormData } from "@/features/time/queries";
import { DEFAULT_TIME_ZONE } from "@/i18n/config";
import { getProjectAccess, requireMember } from "@/lib/dal";
import { formatHours } from "@/lib/duration";
import { leadFirst, type MetricLead } from "@/lib/metric-views";
import { zonedDateKey, zonedInstant } from "@/lib/zoned";

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel grain flex flex-col gap-4 p-4 sm:p-5">
      <h2 className="font-display text-xs tracking-widest text-ink-dim uppercase">{title}</h2>
      {children}
    </section>
  );
}

export default async function MetricsPage({ searchParams }: PageProps<"/metrics">) {
  const { user, workspace, isAdmin } = await requireMember();
  const {
    range: rangeParam,
    from: fromParam,
    to: toParam,
    project: projectParam,
    person: personParam,
    paid: paidParam,
    month: monthParam,
  } = await searchParams;
  const timeZone = user.timeZone ?? DEFAULT_TIME_ZONE;
  const [t, format, form, metrics] = await Promise.all([
    getTranslations("metrics"),
    getFormatter(),
    // Where this person can log time: a double click on a day adds a block there.
    getEntryFormData(user.id, workspace.id),
    getMetrics({
      userId: user.id,
      workspaceId: workspace.id,
      isAdmin,
      timeZone,
      rangeParam,
      fromParam,
      toParam,
      projectParam,
      personParam,
      paidParam,
      monthParam,
    }),
  ]);

  // The current week names its days by weekday ("lun 21"). Anything else names
  // each column by its date ("21 sept"): a day, or the Monday of a week. Days
  // picked on the calendar can cross months, where a weekday and a number
  // could name two different days.
  const byDay = metrics.range.unit === "day";
  const period = byDay ? "daily" : "weekly";
  const columnLabels = metrics.range.buckets.map((bucket) =>
    format.dateTime(
      zonedInstant(bucket, 12 * 60, timeZone),
      metrics.range.key === "week" ? { weekday: "short", day: "numeric" } : { day: "numeric", month: "short" },
    ),
  );
  const today = zonedDateKey(new Date(), timeZone);
  // Today's column gets the one direct label; when today isn't on show, the last one does.
  const todayColumn = byDay ? metrics.range.buckets.indexOf(today) : -1;
  const selectedProject = metrics.projects.find((project) => project.id === metrics.selected);
  // Admins mark the team's hours; anyone else, their own, if they log any.
  const canMarkPaid = isAdmin || (await getProjectAccess(user.id, workspace.id)).persona === "tracker";
  const hasData = metrics.total > 0;
  const unpaidNote = (minutes: number) => (minutes > 0 ? t("unpaid", { hours: formatHours(minutes) }) : t("allPaid"));
  const paidBlocks = t("paidBlocks", { paid: metrics.paidBlocks, total: metrics.blocks });
  const selectedPerson = metrics.people.find((person) => person.id === metrics.person);

  // The view as it stands, for the calendar's arrows: only its month changes.
  const view: MetricsView = {
    period: {
      key: metrics.range.key,
      from: metrics.range.from,
      to: metrics.range.to,
      explicit: metrics.range.explicit,
    },
    project: metrics.selected,
    person: metrics.person,
    paid: metrics.paid,
  };
  const monthHref = (month: string | null) => {
    const query = metricsQuery({ ...view, month });
    return (query ? `/metrics?${query}` : "/metrics") as Route;
  };
  const { calendar } = metrics;
  // The current month is the calendar's default, so it stays out of the URL.
  const shownMonth = calendar.next ? calendar.months[1] : null;
  // One person on show makes "hours per person" a one-bar chart: the headline already says it.
  const leads = leadFirst(metrics.lead).filter((metric) => !(selectedPerson && metric === "people"));

  // The three metrics a view can lead with, each in its card.
  const cards: Record<MetricLead, ReactNode> = {
    evolution: (
      <Card title={t(`${period}.title`)}>
        <PeriodStack
          labels={columnLabels}
          series={metrics.series}
          caption={t(`${period}.caption`)}
          bucketHeader={t(`${period}.bucket`)}
          current={todayColumn === -1 ? undefined : todayColumn}
        />
      </Card>
    ),
    people: (
      <Card title={t("byPerson.title")}>
        <BarTable
          caption={t("byPerson.caption")}
          nameHeader={t("byPerson.name")}
          hoursHeader={t("hours")}
          rows={metrics.byPerson.map((person) => ({
            key: person.id,
            label: person.name,
            sublabel: unpaidNote(person.unpaid),
            minutes: person.minutes,
            paid: person.minutes - person.unpaid,
          }))}
        />
      </Card>
    ),
    tasks: (
      <Card title={t("tasks.title")}>
        {metrics.tasks.length === 0 ? (
          <p className="text-sm text-ink-muted">{t("tasks.empty")}</p>
        ) : (
          <BarTable
            caption={t("tasks.caption")}
            nameHeader={t("tasks.name")}
            hoursHeader={t("hours")}
            rows={metrics.tasks.map((task) => ({
              key: `${task.projectId}:${task.name}`,
              label: task.name,
              sublabel: selectedProject ? undefined : task.projectName,
              color: task.projectColor,
              minutes: task.minutes,
            }))}
          />
        )}
      </Card>
    ),
  };

  return (
    <>
      <RefreshOnFocus />
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5 px-4 pt-6 pb-10">
        {metrics.projects.length === 0 ? (
          <>
            <header className="flex flex-col gap-1">
              <h1 className="poster text-5xl uppercase sm:text-6xl">{t("title")}</h1>
              <p className="text-sm text-ink-muted">{isAdmin ? t("subtitleAdmin") : t("subtitleMember")}</p>
            </header>
            <p className="panel grain p-5 text-sm text-ink-muted">{t("noProjects")}</p>
          </>
        ) : (
          <>
            <MetricsFilters
              heading={<h1 className="poster text-5xl uppercase sm:text-6xl">{t("title")}</h1>}
              period={view.period}
              project={metrics.selected}
              projects={metrics.projects}
              people={metrics.people}
              person={metrics.person}
              paid={metrics.paid}
              month={shownMonth}
              today={today}
              actions={
                canMarkPaid && (
                  <PaidRange
                    // A new view starts clean, without the last mark's message.
                    key={`${metrics.selected}:${metrics.range.from}:${metrics.range.to}`}
                    projects={metrics.projects}
                    initialProject={metrics.selected}
                    today={today}
                    team={isAdmin}
                  />
                )
              }
            />

            {/* Up top and on one screen: the days are what this page is read for first. */}
            <section aria-label={t("calendar.title")} className="panel grain p-3 sm:p-4">
              <AddEntryOnDay projects={form.projects} tasks={form.tasks} suggestions={form.suggestions} timeZone={timeZone}>
                <MetricsCalendar
                  // A new pair of months opens on its own day.
                  key={calendar.months.join(":")}
                  months={calendar.months}
                  from={calendar.from}
                  to={calendar.to}
                  days={calendar.days}
                  blocks={calendar.blocks}
                  today={today}
                  timeZone={timeZone}
                  team={!selectedPerson}
                  previousHref={monthHref(calendar.previous)}
                  nextHref={calendar.next ? monthHref(calendar.next === today.slice(0, 7) ? null : calendar.next) : null}
                  viewer={{ id: user.id, isAdmin }}
                  markPaid={setEntryPaidAction}
                />
              </AddEntryOnDay>
            </section>

            {/* The headline number. Proportional figures, not tabular: it stands alone. */}
            <section className="panel-accent flex flex-col gap-1 p-5">
              <h2 className="text-sm text-ink-muted">
                {selectedPerson && selectedProject
                  ? t("totalOfIn", { person: selectedPerson.name, project: selectedProject.name })
                  : selectedPerson
                    ? t("totalOf", { person: selectedPerson.name })
                    : selectedProject
                    ? t("totalFor", { project: selectedProject.name })
                    : t("total")}
              </h2>
              <p className="poster text-8xl text-accent sm:text-9xl">{formatHours(metrics.total)}</p>
              <p className="digits text-xs text-ink-dim">
                {t("summary", { people: metrics.byPerson.length, projects: metrics.byProject.length })}
              </p>
              {/* With only paid or only unpaid blocks on show, the meter would read all or nothing. */}
              {hasData && !metrics.paid && (
                <div className="mt-3 flex flex-col gap-1.5">
                  <PaidMeter paid={metrics.paidBlocks} total={metrics.blocks} label={paidBlocks} />
                  <p className="digits text-xs text-ink-muted">{`${paidBlocks} · ${unpaidNote(metrics.unpaid)}`}</p>
                </div>
              )}
            </section>

            {!hasData ? (
              <p className="panel grain p-5 text-sm text-ink-muted">{t("empty")}</p>
            ) : metrics.lead === "evolution" ? (
              <>
                {cards.evolution}

                <div className="grid gap-6 lg:grid-cols-2">
                  {!selectedPerson && cards.people}

                  {/* One project selected makes this a one-bar chart: the headline already says it. */}
                  {!selectedProject && (
                    <Card title={t("byProject.title")}>
                      <BarTable
                        caption={t("byProject.caption")}
                        nameHeader={t("byProject.name")}
                        hoursHeader={t("hours")}
                        rows={metrics.byProject.map((project) => ({
                          key: project.id,
                          label: project.name,
                          sublabel: unpaidNote(project.unpaid),
                          color: project.color,
                          minutes: project.minutes,
                          paid: project.minutes - project.unpaid,
                        }))}
                      />
                    </Card>
                  )}

                  {cards.tasks}
                </div>
              </>
            ) : (
              // A project whose admin put another metric first: that one leads
              // and the rest follow, each on its own row. Only a chosen project
              // gets here, so there's no card per project to place.
              leads.map((metric) => <Fragment key={metric}>{cards[metric]}</Fragment>)
            )}
          </>
        )}
      </main>
    </>
  );
}
