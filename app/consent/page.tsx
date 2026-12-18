import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { ConsentCard } from "@/features/agents/components/consent-card";
import { getAgentClientName } from "@/features/agents/queries";
import { isAdmin } from "@/lib/access/permissions";
import { getAccess } from "@/lib/dal";

/** Where an AI agent asking for access lands after its person signs in (see lib/agent-oauth.ts). */
export default async function ConsentPage({ searchParams }: PageProps<"/consent">) {
  const access = await getAccess();
  if (!access) redirect("/sign-in");

  const [t, { client_id: clientId }] = await Promise.all([getTranslations("consent"), searchParams]);
  const client = (typeof clientId === "string" && (await getAgentClientName(clientId))) || t("unknownClient");
  const member = access.member;

  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-4 py-6">
      <ConsentCard
        client={client}
        person={{ name: access.user.name, email: access.user.email }}
        workspace={member?.workspace.name ?? null}
        admin={member !== null && isAdmin(member)}
      />
    </main>
  );
}
