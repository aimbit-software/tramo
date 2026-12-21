"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";

import { ConfirmButton } from "@/components/common/confirm-dialog";
import { DayActionContext } from "@/components/common/day-action";
import { deleteEntryAction } from "@/features/time/entry-actions";
import {
  EntryDialog,
  type EditableEntry,
  type EntryDialogProject,
} from "@/features/time/components/entry-dialog";
import { PaidEntryToggle } from "@/features/time/components/paid-toggles";
import type { SharedTask } from "@/features/time/tasks";

type Shared = {
  projects: EntryDialogProject[];
  tasks: SharedTask[];
  suggestions: Record<string, string[]>;
  timeZone: string;
};

/** Opens the dialog to add a block by hand. */
export function AddEntryButton(props: Shared) {
  const t = useTranslations("entries");
  const [open, setOpen] = useState(false);

  if (props.projects.length === 0) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 rounded-tile bg-raised px-3 py-1.5 font-display text-sm transition-colors duration-150 ease-signature hover:bg-tile motion-reduce:transition-none"
      >
        <Plus className="icon size-4" aria-hidden />
        {t("add")}
      </button>
      <EntryDialog open={open} onClose={() => setOpen(false)} {...props} />
    </>
  );
}

/**
 * Lets the calendar days inside it open the dialog to add a block on that
 * day. Someone who doesn't log time gets nothing to open.
 */
export function AddEntryOnDay({ children, ...props }: Shared & { children: ReactNode }) {
  const [day, setDay] = useState<string | null>(null);

  return (
    <DayActionContext value={props.projects.length > 0 ? setDay : null}>
      {children}
      <EntryDialog open={day !== null} onClose={() => setDay(null)} day={day ?? undefined} {...props} />
    </DayActionContext>
  );
}

const ICON_BUTTON =
  "flex size-8 items-center justify-center rounded-full text-ink-dim transition-colors duration-150 ease-signature hover:bg-raised hover:text-ink motion-reduce:transition-none";

/** Mark as paid, edit and delete for one block. */
export function EntryRowActions({ entry, label, ...shared }: Shared & { entry: EditableEntry; label: string }) {
  const t = useTranslations("entries");
  const [open, setOpen] = useState(false);

  return (
    <div className="flex flex-none items-center">
      <PaidEntryToggle entryId={entry.id} paid={entry.paid} label={label} className={ICON_BUTTON} />
      <button type="button" aria-label={t("editLabel", { entry: label })} onClick={() => setOpen(true)} className={ICON_BUTTON}>
        <Pencil className="icon size-4" aria-hidden />
      </button>
      <ConfirmButton
        className={ICON_BUTTON}
        label={t("deleteLabel", { entry: label })}
        dialogTitle={t("deleteTitle")}
        description={t("deleteBody", { entry: label })}
        confirmLabel={t("deleteConfirm")}
        tone="danger"
        onConfirm={() => deleteEntryAction(entry.id)}
        translateError={(key) => t(`errors.${key as "generic"}`)}
      >
        <Trash2 className="icon size-4" aria-hidden />
      </ConfirmButton>
      <EntryDialog open={open} onClose={() => setOpen(false)} entry={entry} {...shared} />
    </div>
  );
}
