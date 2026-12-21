"use client";

import { CircleDollarSign } from "lucide-react";
import { useTranslations } from "next-intl";
import { useOptimistic, useState, useTransition } from "react";

import { setEntryPaidAction } from "@/features/time/paid-actions";
import type { ActionResult } from "@/lib/form";

/**
 * Runs a mark: it shows at once, and the page's next render confirms it, or
 * brings the old state back along with the error.
 */
function useMark<T>(current: T) {
  const [shown, setShown] = useOptimistic(current);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function mark(next: T, action: () => Promise<ActionResult>) {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      setShown(next);
      const result = await action();
      if (result?.error) setError(result.error);
    });
  }

  return { shown, error, pending, mark };
}

// Floats under its button, so a rare error doesn't move the row around it.
function MarkError({ error }: { error: string | null }) {
  const t = useTranslations("paid.errors");
  if (!error) return null;
  return (
    <p
      role="alert"
      className="absolute top-full right-0 z-10 mt-1 w-max max-w-64 rounded-tile bg-raised px-3 py-2 text-xs text-warn shadow-lg shadow-black/20"
    >
      {t(error as "generic")}
    </p>
  );
}

type PaidEntryToggleProps = {
  entryId: string;
  paid: boolean;
  /** What the block is called, for its accessible name. */
  label: string;
  /** The look of the row's other buttons. */
  className: string;
};

/** Marks one block as paid, or takes the mark off. Its color says which, and the row says it in words. */
export function PaidEntryToggle({ entryId, paid, label, className }: PaidEntryToggleProps) {
  const t = useTranslations("paid");
  const { shown, error, pending, mark } = useMark(paid);

  return (
    <div className="relative flex-none">
      <button
        type="button"
        onClick={() => mark(!shown, () => setEntryPaidAction(entryId, !shown))}
        aria-disabled={pending}
        aria-label={shown ? t("unmarkEntry", { entry: label }) : t("markEntry", { entry: label })}
        data-paid={shown}
        className={`${className} data-[paid=true]:text-accent`}
      >
        <CircleDollarSign className="icon size-4" aria-hidden />
      </button>
      <MarkError error={error} />
    </div>
  );
}
