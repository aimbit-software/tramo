"use client";

import { Check, Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

/** Copies `text` to the clipboard, and says whether it worked for a moment, out loud too. */
export function CopyButton({ text }: { text: string }) {
  const t = useTranslations("common");
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
  }

  const Icon = state === "copied" ? Check : Copy;

  return (
    <button
      type="button"
      onClick={copy}
      className="inline-flex flex-none items-center gap-2 rounded-tile bg-raised px-3 py-2 font-display text-xs transition-colors duration-150 ease-signature hover:bg-tile motion-reduce:transition-none"
    >
      <Icon className="icon size-4" aria-hidden />
      <span aria-live="polite">{state === "idle" ? t("copy") : t(state === "copied" ? "copied" : "copyFailed")}</span>
    </button>
  );
}
