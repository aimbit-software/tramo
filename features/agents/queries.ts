import "server-only";

import { headers } from "next/headers";

import { auth } from "@/lib/auth";

/** The name an agent's client registered with, to show on /consent; null if it gave none or is unknown. */
export async function getAgentClientName(clientId: string): Promise<string | null> {
  try {
    const client = await auth.api.getOAuthClientPublic({ query: { client_id: clientId }, headers: await headers() });
    return client?.client_name || null;
  } catch {
    return null;
  }
}
