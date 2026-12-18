"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { authClient } from "@/lib/auth-client";

const BUTTON =
  "rounded-tile px-4 py-3 font-display text-sm transition-[background-color,opacity] duration-150 ease-signature aria-disabled:cursor-wait aria-disabled:opacity-60 motion-reduce:transition-none";

/**
 * The person's answer to an agent asking for access. Better Auth reads the
 * pending authorization from this page's signed query (lib/auth-client.ts adds
 * it) and answers with where to go next: back to the agent, with or without access.
 */
export function ConsentActions({ canAllow }: { canAllow: boolean }) {
  const t = useTranslations("consent");
  const tCommon = useTranslations("common");
  const [pending, setPending] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);

  async function answer(accept: boolean) {
    // aria-disabled keeps the buttons focusable, so a second press lands here.
    if (pending !== null) return;
    setPending(accept);
    setFailed(false);
    const { data, error } = await authClient.$fetch<{ url?: string }>("/oauth2/consent", {
      method: "POST",
      body: { accept },
    });
    if (error || !data?.url) {
      setFailed(true);
      setPending(null);
      return;
    }
    // On the way out, so the buttons stay busy.
    window.location.assign(data.url);
  }

  const label = (accept: boolean) => (pending === accept ? tCommon("processing") : t(accept ? "allow" : "deny"));

  return (
    <div className="flex flex-col gap-3">
      <div className={`grid gap-2 ${canAllow ? "grid-cols-2" : "grid-cols-1"}`}>
        <button
          type="button"
          onClick={() => answer(false)}
          aria-disabled={pending !== null}
          className={`${BUTTON} bg-raised text-ink hover:bg-tile`}
        >
          {label(false)}
        </button>
        {canAllow && (
          <button
            type="button"
            onClick={() => answer(true)}
            aria-disabled={pending !== null}
            className={`${BUTTON} bg-accent font-medium text-on-accent hover:opacity-90`}
          >
            {label(true)}
          </button>
        )}
      </div>
      {failed && (
        <p role="alert" className="text-center text-sm text-warn">
          {t("failed")}
        </p>
      )}
    </div>
  );
}
