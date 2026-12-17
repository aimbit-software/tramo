import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { Logo } from "@/components/global/logo";
import { ConsentActions } from "@/features/agents/components/consent-actions";
import { getAgentClientName } from "@/features/agents/queries";
import { isAdmin } from "@/lib/access/permissions";
import { getAccess } from "@/lib/dal";

/** Where an AI agent asking for access lands after its person signs in (see lib/auth.ts). */
export default async function ConsentPage({ searchParams }: PageProps<"/consent">) {
  const access = await getAccess();
  if (!access) redirect("/sign-in");

  const [t, { client_id: clientId }] = await Promise.all([getTranslations("consent"), searchParams]);
  const client = (typeof clientId === "string" && (await getAgentClientName(clientId))) || t("unknownClient");
  const member = access.member;
  const abilities = ["read", "timer", "entries", "paid", ...(member && isAdmin(member) ? (["admin"] as const) : [])] as const;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-8 px-4 py-16">
      <Logo name={t("title")} size="lg" />

      <section className="panel grain flex flex-col gap-5 p-6">
        <h1 className="poster text-5xl uppercase">{t("title")}</h1>
        <p className="text-sm text-ink">{t("intro", { client })}</p>

        {member ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-ink-muted">{t("can")}</p>
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm text-ink-muted">
              {abilities.map((ability) => (
                <li key={ability}>{t(`abilities.${ability}`)}</li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-sm text-warn">{t("noAccess")}</p>
        )}

        <ConsentActions canAllow={member !== null} />
      </section>
    </main>
  );
}
