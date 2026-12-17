import type { PrismaClient } from "@/generated/prisma/client";
import { isAdmin } from "@/lib/access/permissions";

/**
 * Who an AI agent acts as: the person who signed it in, with that person's
 * workspace, role and time zone. Agents get exactly the person's access, read
 * from the database on every request, so a removal or a role change reaches
 * the agent on its next call, as it does the app.
 */
export type AgentAccess = {
  userId: string;
  name: string;
  email: string;
  timeZone: string;
  workspaceId: string;
  workspaceName: string;
  isAdmin: boolean;
};

/** Null unless the person is an active member somewhere: nobody else may act through an agent. */
export async function loadAgentAccess(db: PrismaClient, userId: string): Promise<AgentAccess | null> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      timeZone: true,
      // The workspace the app shows: with several, the first one joined.
      memberships: {
        where: { status: "ACTIVE" },
        orderBy: { createdAt: "asc" },
        take: 1,
        select: { role: true, status: true, workspace: { select: { id: true, name: true } } },
      },
    },
  });
  const member = user?.memberships[0];
  if (!user || !member) return null;

  return {
    userId: user.id,
    name: user.name,
    email: user.email,
    timeZone: user.timeZone,
    workspaceId: member.workspace.id,
    workspaceName: member.workspace.name,
    isAdmin: isAdmin(member),
  };
}
