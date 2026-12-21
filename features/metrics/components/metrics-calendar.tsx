"use client";

import { ChevronLeft, ChevronRight, CircleDollarSign, Plus, X } from "lucide-react";
import type { Route } from "next";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useOptimistic,
  useRef,
  useState,
  useTransition,
  type KeyboardEvent,
  type RefObject,
} from "react";

import { Avatar } from "@/components/common/avatar";
import { useDayAction } from "@/components/common/day-action";
import { useAnchoredPopover } from "@/components/common/use-anchored-popover";
import {
  calendarKeyTarget,
  canMarkPaid,
  monthDays,
  weekRows,
  type CalendarBlock,
  type CalendarDay,
  type Month,
} from "@/features/metrics/calendar";
import { weekdayNames } from "@/lib/dates";
import { formatHours } from "@/lib/duration";
import type { ActionResult } from "@/lib/form";
import { zonedInstant } from "@/lib/zoned";

type Viewer = { id: string; isAdmin: boolean };
/** Marks a block as paid, or takes the mark off: a Server Action the page hands in. */
type MarkPaid = (entryId: string, paid: boolean) => Promise<ActionResult>;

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
  /** Who's looking: their own blocks, or anyone's for an admin, can be marked as paid from a day. */
  viewer: Viewer;
  markPaid: MarkPaid;
};

const NAV_BUTTON =
  "flex size-7 flex-none items-center justify-center rounded-tile text-ink-muted transition-colors duration-150 ease-signature hover:bg-raised hover:text-ink motion-reduce:transition-none aria-disabled:pointer-events-none aria-disabled:opacity-40";

/**
 * Two months of work, day by day: how much was tracked each day, how much of
 * it is paid, and who worked. Picking a day opens its blocks right next to it;
 * a double click on a day that has come adds a block on it, when whoever
 * renders the calendar offers that (useDayAction). In a day's panel, each
 * block the viewer may mark has its own "paid" switch.
 *
 * The days form one grid for the keyboard (WAI-ARIA APG): the arrows walk
 * them across both months, Enter opens the day, Escape closes it.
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
  viewer,
  markPaid,
}: MetricsCalendarProps) {
  const t = useTranslations("metrics.calendar");
  const format = useFormatter();
  const locale = useLocale();
  const addOn = useDayAction();

  const [active, setActive] = useState(() => (today >= from && today <= to ? today : to));
  const [open, setOpen] = useState<string | null>(null);
  const cells = useRef(new Map<string, HTMLButtonElement>());
  // The open day's cell, which its panel opens next to.
  const anchor = useRef<HTMLButtonElement | null>(null);

  // Focus follows the active day only when the keyboard moved it.
  const followFocus = useRef(false);
  useLayoutEffect(() => {
    if (!followFocus.current) return;
    followFocus.current = false;
    cells.current.get(active)?.focus();
  }, [active]);

  function moveTo(day: string) {
    followFocus.current = true;
    setOpen(null);
    setActive(day);
  }

  // The arrows walk the days across both months, so each grid hands its keys to the same handler.
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const target = calendarKeyTarget(active, event.key, { from, to });
    if (!target) return;
    event.preventDefault();
    moveTo(target);
  }

  function close(restoreFocus: boolean) {
    if (restoreFocus && open) cells.current.get(open)?.focus();
    setOpen(null);
  }

  // A block can only be added on a day that has come.
  const canAdd = (day: string) => addOn !== null && day <= today;
  function add(day: string) {
    if (!canAdd(day)) return;
    setOpen(null);
    // The dialog hands focus back to whatever had it: the day, not a panel that's gone.
    cells.current.get(day)?.focus();
    addOn?.(day);
  }

  const busiest = Math.max(1, ...Object.values(days).map((day) => day.minutes));
  const weekdays = weekdayNames(locale);
  // Both months take as many rows as the longer one, so they line up side by side.
  const rows = Math.max(...months.map(weekRows));
  const noon = (day: string) => zonedInstant(day, 12 * 60, timeZone);
  const monthName = (month: Month) =>
    format.dateTime(noon(`${month}-01`), {
      month: "long",
      year: "numeric",
      timeZone,
    });

  return (
    <div data-tour="metrics-calendar" className="flex flex-col gap-3">
      <div className="grid gap-x-6 gap-y-5 md:grid-cols-2">
        {months.map((month, index) => {
          const cellsOfMonth = monthDays(month);
          return (
            <div key={month} className="flex min-w-0 flex-col gap-1.5">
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
                    <span
                      key={weekday}
                      role="columnheader"
                      className="pb-0.5 text-center font-display text-xs text-ink-dim"
                    >
                      {weekday}
                    </span>
                  ))}
                </div>
                {Array.from({ length: rows }, (_, week) => (
                  <div role="row" key={week} className="mt-1 grid grid-cols-7 gap-1">
                    {cellsOfMonth.slice(week * 7, week * 7 + 7).map((day, weekday) => {
                      if (!day) return <span role="gridcell" key={`${month}-${week}-${weekday}`} />;
                      const summary = days[day];
                      return (
                        <span role="gridcell" aria-selected={day === open} key={day}>
                          <DayCell
                            ref={(element) => {
                              if (element) cells.current.set(day, element);
                              else cells.current.delete(day);
                            }}
                            day={day}
                            summary={summary}
                            busiest={busiest}
                            team={team}
                            today={day === today}
                            future={day > today}
                            open={day === open}
                            tabbable={day === active}
                            onOpen={() => {
                              anchor.current = cells.current.get(day) ?? null;
                              setActive(day);
                              setOpen(day);
                            }}
                            onAdd={() => add(day)}
                          />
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

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-ink-muted">
        <span className="flex items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-1 w-4 rounded-full bg-accent" />
            {t("paid")}
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-1 w-4 rounded-full bg-accent opacity-40" />
            {t("unpaid")}
          </span>
        </span>
        <span className="text-ink-dim">{addOn ? t("hintAdd") : t("hint")}</span>
      </div>

      {open && (
        <DayPopover
          // Each day opens its own panel, placed next to it.
          key={open}
          anchor={anchor}
          title={format.dateTime(noon(open), {
            weekday: "long",
            day: "numeric",
            month: "long",
            timeZone,
          })}
          summary={days[open]}
          blocks={blocks.filter((block) => block.day === open)}
          timeZone={timeZone}
          viewer={viewer}
          markPaid={markPaid}
          onClose={close}
          onAdd={canAdd(open) ? () => add(open) : null}
        />
      )}
    </div>
  );
}

type DayCellProps = {
  ref: (element: HTMLButtonElement | null) => void;
  day: string;
  summary: CalendarDay | undefined;
  busiest: number;
  team: boolean;
  today: boolean;
  future: boolean;
  open: boolean;
  /** The one day Tab lands on in the grid (roving tabindex). */
  tabbable: boolean;
  onOpen: () => void;
  onAdd: () => void;
};

/** One day: its number, its hours, a bar of how much is paid and, for the team, who worked. */
function DayCell({ ref, day, summary, busiest, team, today, future, open, tabbable, onOpen, onAdd }: DayCellProps) {
  const t = useTranslations("metrics.calendar");
  const unpaid = summary ? summary.minutes - summary.paid : 0;
  // Up to three faces fit; past that, two and how many more.
  const faces = summary && summary.people.length > 3 ? 2 : 3;

  return (
    <button
      ref={ref}
      type="button"
      tabIndex={tabbable ? 0 : -1}
      onClick={onOpen}
      onDoubleClick={onAdd}
      aria-current={today ? "date" : undefined}
      aria-haspopup="dialog"
      aria-expanded={open}
      className={`flex h-14 w-full flex-col gap-1.5 rounded-tile p-1 text-left transition-colors duration-150 ease-signature select-none motion-reduce:transition-none sm:p-1.5 ${
        summary
          ? "bg-raised hover:bg-tile"
          : // A day without blocks keeps a faint frame, so the grid still reads as days.
            `ring-1 ring-inset hover:bg-raised ${future ? "ring-ink/5" : "ring-ink/10"}`
      } ${open ? "outline-2 outline-accent" : ""}`}
    >
      {/* The day and, for the team, who worked on it; then the hours, then how much is paid. */}
      <span className="flex h-3.5 items-center justify-between gap-1">
        <span
          className={`digits text-[11px] leading-none ${
            today ? "font-semibold text-accent" : summary ? "text-ink-muted" : "text-ink-dim"
          } ${future ? "opacity-60" : ""}`}
        >
          {Number(day.slice(8))}
        </span>
        {summary && team && (
          <span aria-hidden className="hidden items-center -space-x-1 sm:flex">
            {summary.people.slice(0, faces).map((person) => (
              <Avatar key={person.id} name={person.name} size="xs" />
            ))}
            {summary.people.length > faces && (
              <span className="digits pl-1 text-[10px] leading-none text-ink-dim">
                {t("more", { count: summary.people.length - faces })}
              </span>
            )}
          </span>
        )}
      </span>
      {summary && (
        <>
          <span className="digits text-xs leading-none font-medium sm:text-sm">{formatHours(summary.minutes)}</span>
          {/* As long as the day's share of the busiest one: paid solid, the rest lighter. */}
          <span
            aria-hidden
            className="mt-auto flex h-1 gap-px"
            style={{ width: `${((summary.minutes / busiest) * 100).toFixed(1)}%` }}
          >
            {summary.paid > 0 && <span className="rounded-full bg-accent" style={{ flexGrow: summary.paid }} />}
            {unpaid > 0 && <span className="rounded-full bg-accent opacity-40" style={{ flexGrow: unpaid }} />}
          </span>
        </>
      )}
      <span className="sr-only">
        {`: ${
          summary
            ? t("daySummary", {
                hours: formatHours(summary.minutes),
                blocks: summary.blocks,
                paid: formatHours(summary.paid),
              }) + (team ? `. ${summary.people.map((person) => person.name).join(", ")}` : "")
            : t("noBlocks")
        }`}
      </span>
    </button>
  );
}

type DayPopoverProps = {
  anchor: RefObject<HTMLButtonElement | null>;
  title: string;
  summary: CalendarDay | undefined;
  blocks: CalendarBlock[];
  timeZone: string;
  viewer: Viewer;
  markPaid: MarkPaid;
  onClose: (restoreFocus: boolean) => void;
  /** Adds a block on this day; null when this person can't, or the day hasn't come. */
  onAdd: (() => void) | null;
};

/**
 * A day's blocks, in a panel next to the day (a non-modal dialog). It takes
 * focus when it opens; Escape or the close button hand it back to the day,
 * and a click anywhere else just closes it.
 */
function DayPopover({ anchor, title, summary, blocks, timeZone, viewer, markPaid, onClose, onAdd }: DayPopoverProps) {
  const t = useTranslations("metrics.calendar");
  const format = useFormatter();
  const titleId = useId();
  const panel = useAnchoredPopover<HTMLDivElement>({ open: true, anchor, gap: 6, side: "beside" });
  const time = (instant: Date) => format.dateTime(instant, { timeStyle: "short", timeZone });

  useLayoutEffect(() => {
    panel.current?.focus();
  }, [panel]);

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (panel.current?.contains(target) || anchor.current?.contains(target)) return;
      onClose(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [panel, anchor, onClose]);

  return (
    <div
      ref={panel}
      // Shown and placed by useAnchoredPopover.
      popover="manual"
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        onClose(true);
      }}
      // Undo the browser's popover defaults (centered, bordered, scrolling)
      // for our own panel; top/left are set by useAnchoredPopover.
      className="panel grain menu-pop fixed inset-auto m-0 flex max-h-[min(28rem,calc(100vh-1rem))] w-80 max-w-[calc(100vw-1rem)] flex-col overflow-hidden border-0 p-0 text-ink shadow-lg shadow-black/25 outline-none"
    >
      <div className="flex items-start justify-between gap-3 px-4 pt-3.5 pb-2.5">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 id={titleId} className="font-display text-sm font-medium first-letter:uppercase">
            {title}
          </h3>
          <p className="digits text-xs text-ink-muted">
            {summary
              ? t("dayTotal", {
                  hours: formatHours(summary.minutes),
                  blocks: summary.blocks,
                  paid: formatHours(summary.paid),
                })
              : t("empty")}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onClose(true)}
          aria-label={t("close")}
          className="-mr-1.5 flex size-7 flex-none items-center justify-center rounded-full text-ink-dim transition-colors duration-150 ease-signature hover:bg-raised hover:text-ink motion-reduce:transition-none"
        >
          <X className="icon size-4" aria-hidden />
        </button>
      </div>

      {blocks.length > 0 && (
        <ul className="flex min-h-0 flex-col gap-1 overflow-y-auto px-2 pb-2">
          {blocks.map((block) => {
            const span = `${time(block.startedAt)}–${block.endedAt ? time(block.endedAt) : t("running")}`;
            return (
              <li key={block.id} className="flex gap-2.5 rounded-tile bg-raised px-2.5 py-2">
                <Avatar name={block.personName} size="sm" />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-sm">{block.personName}</span>
                    <span className="digits flex-none text-sm">{formatHours(block.minutes)}</span>
                  </span>
                  <span className="flex items-center gap-1.5 text-xs text-ink-muted">
                    <span
                      aria-hidden
                      className="size-2 flex-none rounded-full"
                      style={{
                        backgroundColor: `var(--color-project-${block.projectColor})`,
                      }}
                    />
                    <span className="truncate">{block.projectName}</span>
                    <span className="digits ml-auto flex-none text-ink-dim">{span}</span>
                  </span>
                  {/* A mark that fails says why on a line of its own, under the switch. */}
                  <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
                    <span className="min-w-0 flex-1 truncate text-ink-muted">
                      {[block.task, block.description].filter(Boolean).join(" · ") || t("noDetail")}
                    </span>
                    {canMarkPaid(block, viewer) ? (
                      <PaidSwitch
                        entryId={block.id}
                        paid={block.paid}
                        entry={`${block.personName}, ${span}`}
                        markPaid={markPaid}
                      />
                    ) : (
                      <span
                        className={`flex flex-none items-center gap-1 ${block.paid ? "text-accent" : "text-ink-dim"}`}
                      >
                        {block.paid && <CircleDollarSign className="icon size-3" aria-hidden />}
                        {block.paid ? t("paidOne") : t("unpaidOne")}
                      </span>
                    )}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {onAdd && (
        <div className="hairline-t p-1.5">
          <button
            type="button"
            onClick={onAdd}
            className="flex w-full items-center gap-2 rounded-tile px-2.5 py-2 font-display text-sm text-ink-muted transition-colors duration-150 ease-signature hover:bg-raised hover:text-ink motion-reduce:transition-none"
          >
            <Plus className="icon size-4" aria-hidden />
            {t("add")}
          </button>
        </div>
      )}
    </div>
  );
}

type PaidSwitchProps = {
  entryId: string;
  paid: boolean;
  /** Whose block and when, for its accessible name. */
  entry: string;
  markPaid: MarkPaid;
};

/**
 * Marks one block as paid, or takes the mark off: a switch (WAI-ARIA APG)
 * whose label stays "Pagado" while its state flips. The change shows at once;
 * the page's next render confirms it, or brings the old state back along with
 * the error.
 */
function PaidSwitch({ entryId, paid, entry, markPaid }: PaidSwitchProps) {
  const t = useTranslations("metrics.calendar");
  const errors = useTranslations("paid.errors");
  const [shown, setShown] = useOptimistic(paid);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function toggle() {
    if (pending) return;
    const next = !shown;
    setError(null);
    startTransition(async () => {
      setShown(next);
      const result = await markPaid(entryId, next);
      if (result?.error) setError(result.error);
    });
  }

  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={shown}
        aria-label={t("paidSwitch", { entry })}
        aria-disabled={pending}
        onClick={toggle}
        className="group -my-0.5 flex flex-none items-center gap-1.5 rounded-full py-0.5 pr-0.5 pl-1.5 font-display text-xs text-ink-dim transition-colors duration-150 ease-signature hover:text-ink motion-reduce:transition-none aria-checked:text-accent aria-disabled:cursor-progress"
      >
        {t("paidOne")}
        <span
          aria-hidden
          className="relative h-3.5 w-6 flex-none rounded-full bg-tile transition-colors duration-150 ease-signature group-aria-checked:bg-accent motion-reduce:transition-none"
        >
          <span className="absolute top-0.5 left-0.5 size-2.5 rounded-full bg-ink-dim transition duration-150 ease-signature group-aria-checked:translate-x-2.5 group-aria-checked:bg-on-accent motion-reduce:transition-none" />
        </span>
      </button>
      {error && (
        <span role="alert" className="basis-full text-right text-[11px] text-warn">
          {errors(error as "generic")}
        </span>
      )}
    </>
  );
}
