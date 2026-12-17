"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { authClient } from "@/lib/auth-client";

/**
 * The person's answer to an agent asking for access. Better Auth reads the
 * pending authorization from this page's signed query (lib/auth-client.ts adds
 * it) and answers with where to go next: back to the agent, with or without access.
 */
export function ConsentActions({ canAllow }: { canAllow: boolean }) {
  const t = useTranslations("consent");
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function answer(accept: boolean) {
    // aria-disabled keeps the buttons focusable, so a second press lands here.
    if (pending) return;
    setPending(true);
    setFailed(false);
    const { data, error } = await authClient.$fetch<{ url?: string }>("/oauth2/consent", {
      method: "POST",
      body: { accept },
    });
    if (error || !data?.url) {
      setFailed(true);
      setPending(false);
      return;
    }
    // On the way out, so `pending` stays.
    window.location.assign(data.url);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {canAllow && (
          <button
            type="button"
            onClick={() => answer(true)}
            aria-disabled={pending}
            className="rounded-tile bg-accent px-4 py-2.5 font-display text-sm font-medium text-on-accent transition-opacity duration-150 ease-signature hover:opacity-90 aria-disabled:cursor-wait aria-disabled:opacity-60 motion-reduce:transition-none"
          >
            {t("allow")}
          </button>
        )}
        <button
          type="button"
          onClick={() => answer(false)}
          aria-disabled={pending}
          className="rounded-tile bg-raised px-4 py-2.5 font-display text-sm transition-colors duration-150 ease-signature hover:bg-tile aria-disabled:cursor-wait aria-disabled:opacity-60 motion-reduce:transition-none"
        >
          {t("deny")}
        </button>
      </div>
      {failed && (
        <p role="alert" className="text-sm text-warn">
          {t("failed")}
        </p>
      )}
    </div>
  );
}
