"use client";

import { ChevronLeft, ChevronRight, CircleDollarSign } from "lucide-react";
import type { Route } from "next";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

import { Avatar } from "@/components/common/avatar";
import {
  calendarKeyTarget,
  monthDays,
  type CalendarBlock,
  type CalendarDay,
  type Month,
} from "@/features/metrics/calendar";
import { weekdayNames } from "@/lib/dates";
import { formatHours } from "@/lib/duration";
import { zonedInstant } from "@/lib/zoned";

type MetricsCalendarProps = {
  months: [Month, Month];
  from: string;
  to: string;
  days: Record<string, CalendarDay>;
  blocks: CalendarBlock[];
  /** Today on the viewer's calendar. */
  today: string;
  timeZone: string;
  /** Everyone's hours on show: each day says who worked. */
  team: boolean;
  previousHref: Route;
  nextHref: Route | null;
};

// People drawn on a day before the rest becomes a number.
const FACES = 3;

const NAV_BUTTON =
  "flex size-8 flex-none items-center justify-center rounded-tile text-ink-muted transition-colors duration-150 ease-signature hover:bg-raised hover:text-ink motion-reduce:transition-none aria-disabled:pointer-events-none aria-disabled:opacity-40";

/**
 * Two months of work, day by day: how much was tracked each day, how much of
 * it is paid, and who worked. Picking a day lists its blocks underneath. The
 * days form one grid for the keyboard (WAI-ARIA APG): the arrows walk them,
 * across both months, and the detail follows.
 */
export function MetricsCalendar({
  months,
  from,
  to,
  days,
  blocks,
  today,
  timeZone,
  team,
  previousHref,
  nextHref,
}: MetricsCalendarProps) {
  const t = useTranslations("metrics.calendar");
  const format = useFormatter();
  const locale = useLocale();

  const worked = Object.keys(days).sort();
  // It opens on today when there's work on it, or else the last day with some.
  const [selected, setSelected] = useState<string | null>(() => (days[today] ? today : (worked.at(-1) ?? null)));
  const inWindow = (day: string) => day >= from && day <= to;
  const active = selected ?? (inWindow(today) ? today : to);

  const activeCell = useRef<HTMLButtonElement>(null);
  // Focus follows the selection only when the keyboard moved it.
  const followFocus = useRef(false);
  useLayoutEffect(() => {
    if (!followFocus.current) return;
    followFocus.current = false;
    activeCell.current?.focus();
  }, [active]);

  // The arrows walk the days across both months, so each grid hands its keys to the same handler.
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const target = calendarKeyTarget(active, event.key, { from, to });
    if (!target) return;
    event.preventDefault();
    followFocus.current = true;
    setSelected(target);
  }

  const busiest = Math.max(1, ...Object.values(days).map((day) => day.minutes));
  const weekdays = weekdayNames(locale);
  const noon = (day: string) => zonedInstant(day, 12 * 60, timeZone);
  const monthName = (month: Month) => format.dateTime(noon(`${month}-01`), { month: "long", year: "numeric", timeZone });
  const time = (instant: Date) => format.dateTime(instant, { timeStyle: "short", timeZone });

  const detail = selected ? blocks.filter((block) => block.day === selected) : [];
  const selectedDay = selected ? days[selected] : undefined;

  return (
    <div data-tour="metrics-calendar" className="flex flex-col gap-4">
      <div className="grid gap-6 md:grid-cols-2">
        {months.map((month, index) => {
          const cells = monthDays(month);
          return (
            <div key={month} className="flex min-w-0 flex-col gap-2">
              {/* The arrows sit at the outer edges: back from the first month, forward from the last. */}
              <div className={`flex items-center gap-1 ${index === 0 ? "" : "flex-row-reverse justify-between"}`}>
                {index === 0 ? (
                  <Link href={previousHref} scroll={false} aria-label={t("previous")} className={NAV_BUTTON}>
                    <ChevronLeft className="icon size-4" aria-hidden />
                  </Link>
                ) : nextHref ? (
                  <Link href={nextHref} scroll={false} aria-label={t("next")} className={NAV_BUTTON}>
                    <ChevronRight className="icon size-4" aria-hidden />
                  </Link>
                ) : (
                  <span aria-label={t("next")} aria-disabled role="link" className={NAV_BUTTON}>
                    <ChevronRight className="icon size-4" aria-hidden />
                  </span>
                )}
                <p aria-hidden className="font-display text-xs tracking-widest text-ink-muted uppercase">
                  {monthName(month)}
                </p>
              </div>
              <div role="grid" aria-label={monthName(month)} onKeyDown={onKeyDown}>
                <div role="row" className="grid grid-cols-7 gap-1">
                  {weekdays.map((weekday) => (
                    <span key={weekday} role="columnheader" className="py-1 text-center font-display text-xs text-ink-dim">
                      {weekday}
                    </span>
                  ))}
                </div>
                {Array.from({ length: 6 }, (_, week) => (
                  <div role="row" key={week} className="mt-1 grid grid-cols-7 gap-1">
                    {cells.slice(week * 7, week * 7 + 7).map((day, weekday) => {
                      if (!day) return <span role="gridcell" key={`${month}-${week}-${weekday}`} />;
                      const summary = days[day];
                      const isSelected = day === selected;
                      const isActive = day === active;
                      const isToday = day === today;
                      const unpaid = summary ? summary.minutes - summary.paid : 0;
                      const names = summary?.people.map((person) => person.name).join(", ") ?? "";

                      return (
                        <span role="gridcell" aria-selected={isSelected} key={day}>
                          <button
                            ref={isActive ? activeCell : undefined}
                            type="button"
                            // Roving: only one day is tabbable, so Tab leaves the grid.
                            tabIndex={isActive ? 0 : -1}
                            onClick={() => setSelected(day)}
                            aria-current={isToday ? "date" : undefined}
                            className={`flex min-h-14 w-full flex-col gap-1 rounded-tile p-1 text-left transition-colors duration-150 ease-signature motion-reduce:transition-none sm:min-h-16 sm:p-1.5 ${
                              summary ? "bg-raised hover:bg-tile" : "hover:bg-raised"
                            } ${isSelected ? "outline-2 outline-accent" : isToday ? "outline-1 outline-ink-dim" : ""}`}
                          >
                            <span className={`digits text-xs ${summary ? "text-ink-muted" : "text-ink-dim"}`}>
                              {Number(day.slice(8))}
                            </span>
                            {summary && (
                              <>
                                <span className="digits text-xs font-medium sm:text-sm">{formatHours(summary.minutes)}</span>
                                {/* As long as the day's share of the busiest one: paid solid, the rest lighter. */}
                                <span
                                  aria-hidden
                                  className="flex h-1 gap-px"
                                  style={{ width: `${((summary.minutes / busiest) * 100).toFixed(1)}%` }}
                                >
                                  {summary.paid > 0 && (
                                    <span className="rounded-full bg-accent" style={{ flexGrow: summary.paid }} />
                                  )}
                                  {unpaid > 0 && (
                                    <span className="rounded-full bg-accent opacity-40" style={{ flexGrow: unpaid }} />
                                  )}
                                </span>
                                {team && (
                                  <span aria-hidden className="hidden items-center -space-x-1 sm:flex">
                                    {summary.people.slice(0, FACES).map((person) => (
                                      <Avatar key={person.id} name={person.name} size="xs" />
                                    ))}
                                    {summary.people.length > FACES && (
                                      <span className="digits pl-1.5 text-[10px] text-ink-dim">
                                        {t("more", { count: summary.people.length - FACES })}
                                      </span>
                                    )}
                                  </span>
                                )}
                              </>
                            )}
                            <span className="sr-only">
                              {`: ${
                                summary
                                  ? t("daySummary", {
                                      hours: formatHours(summary.minutes),
                                      blocks: summary.blocks,
                                      paid: formatHours(summary.paid),
                                    }) + (team ? `. ${names}` : "")
                                  : t("noBlocks")
                              }`}
                            </span>
                          </button>
                        </span>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-4 text-xs text-ink-muted">
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="h-1 w-4 rounded-full bg-accent" />
          {t("paid")}
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="h-1 w-4 rounded-full bg-accent opacity-40" />
          {t("unpaid")}
        </span>
      </div>

      <section aria-live="polite" className="hairline-t flex flex-col gap-3 pt-4">
        {!selected ? (
          <p className="text-sm text-ink-muted">{t("pickDay")}</p>
        ) : (
          <>
            <h3 className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-display text-sm first-letter:uppercase">
                {format.dateTime(noon(selected), { weekday: "long", day: "numeric", month: "long", timeZone })}
              </span>
              {selectedDay && (
                <span className="digits text-xs text-ink-muted">
                  {t("dayTotal", {
                    hours: formatHours(selectedDay.minutes),
                    blocks: selectedDay.blocks,
                    paid: formatHours(selectedDay.paid),
                  })}
                </span>
              )}
            </h3>
            {detail.length === 0 ? (
              <p className="text-sm text-ink-muted">{t("empty")}</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {detail.map((block) => (
                  <li key={block.id} className="flex items-center gap-3 rounded-tile bg-raised px-3 py-2">
                    <Avatar name={block.personName} size="sm" />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="flex min-w-0 items-center gap-2 text-sm">
                        <span className="truncate">{block.personName}</span>
                        <span
                          aria-hidden
                          className="size-2 flex-none rounded-full"
                          style={{ backgroundColor: `var(--color-project-${block.projectColor})` }}
                        />
                        <span className="truncate text-ink-muted">{block.projectName}</span>
                      </span>
                      <span className="truncate text-xs text-ink-muted">
                        {[block.task, block.description].filter(Boolean).join(" · ") || t("noDetail")}
                      </span>
                    </div>
                    <div className="flex flex-none flex-col items-end gap-0.5">
                      <span className="digits text-sm">{formatHours(block.minutes)}</span>
                      <span className="digits text-xs text-ink-dim">
                        {`${time(block.startedAt)}–${block.endedAt ? time(block.endedAt) : t("running")}`}
                      </span>
                    </div>
                    <span
                      className={`flex w-20 flex-none items-center justify-end gap-1 text-xs ${block.paid ? "text-accent" : "text-ink-dim"}`}
                    >
                      {block.paid && <CircleDollarSign className="icon size-3.5" aria-hidden />}
                      {block.paid ? t("paidOne") : t("unpaidOne")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
    </div>
  );
}
