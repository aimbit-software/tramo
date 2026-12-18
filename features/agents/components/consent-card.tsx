import { BadgeCheck, Bot, Eye, KeyRound, PencilLine, ShieldCheck, Timer } from "lucide-react";
import { useTranslations } from "next-intl";

import { Avatar } from "@/components/common/avatar";
import { LogoMark } from "@/components/global/logo";
import { ConsentActions } from "@/features/agents/components/consent-actions";

const ABILITY_ICONS = {
  read: Eye,
  timer: Timer,
  entries: PencilLine,
  paid: BadgeCheck,
  admin: ShieldCheck,
} as const;

type Ability = keyof typeof ABILITY_ICONS;

/** The agent reaching Tramo: its tile, a few dots, the hexagon. */
function Connection() {
  return (
    <div aria-hidden className="flex items-center justify-center gap-3">
      <span className="tile size-12">
        <Bot className="icon size-6 text-ink" />
      </span>
      <span className="flex items-center gap-1.5">
        <span className="size-1 rounded-full bg-ink-dim" />
        <span className="size-1.5 rounded-full bg-accent" />
        <span className="size-1 rounded-full bg-ink-dim" />
      </span>
      <LogoMark className="h-12" />
    </div>
  );
}

/**
 * What an AI agent asks for on /consent: who it is, whose account it gets, and
 * what it will be able to do with it. Short enough to fit a laptop screen whole.
 */
export function ConsentCard({
  client,
  person,
  workspace,
  admin,
}: {
  client: string;
  person: { name: string; email: string };
  /** Null when the person isn't an active member yet: the agent couldn't do anything. */
  workspace: string | null;
  admin: boolean;
}) {
  const t = useTranslations("consent");
  const abilities: Ability[] = ["read", "timer", "entries", "paid", ...(admin ? (["admin"] as const) : [])];

  return (
    <section aria-labelledby="consent-title" className="panel grain flex flex-col gap-5 p-6 sm:p-7">
      <Connection />

      <header className="flex flex-col items-center gap-2 text-center">
        <h1 id="consent-title" className="poster text-4xl uppercase sm:text-5xl">
          {t("title")}
        </h1>
        <p className="text-sm text-ink-muted">
          {t.rich("intro", { client, b: (chunks) => <strong className="font-medium text-ink">{chunks}</strong> })}
        </p>
      </header>

      <div role="group" aria-label={t("account")} className="flex items-center gap-3 rounded-tile bg-raised px-3 py-2.5">
        <Avatar name={person.name} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm text-ink">{person.name}</p>
          <p className="truncate text-xs text-ink-dim">{person.email}</p>
        </div>
        {workspace && <span className="max-w-[40%] flex-none truncate text-xs text-ink-muted">{workspace}</span>}
      </div>

      {workspace ? (
        <div className="flex flex-col gap-2.5">
          <h2 className="font-display text-xs tracking-widest text-ink-dim uppercase">{t("can")}</h2>
          <ul className="flex flex-col gap-2">
            {abilities.map((ability) => {
              const Icon = ABILITY_ICONS[ability];
              return (
                <li key={ability} className="flex items-center gap-3 text-sm text-ink-muted">
                  <span className="tile size-7 flex-none">
                    <Icon className="icon size-3.5 text-accent" aria-hidden />
                  </span>
                  {t(`abilities.${ability}`)}
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <p className="text-sm text-warn">{t("noAccess")}</p>
      )}

      {workspace && (
        <p className="flex items-start gap-2 text-xs text-pretty text-ink-dim">
          <KeyRound className="icon mt-px size-3.5 flex-none" aria-hidden />
          {t("note")}
        </p>
      )}

      <ConsentActions canAllow={workspace !== null} />
    </section>
  );
}
