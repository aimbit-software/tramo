import "server-only";

import { z } from "zod";

import {
  approveMember,
  inviteToWorkspace,
  rejectMember,
  revokeInvitation,
  setMemberRole,
  type MemberResult,
} from "@/features/members/members";
import { INVITED_PROJECT_ROLES, inviteSchema, WORKSPACE_ROLES } from "@/features/members/schema";
import { parseEmailList } from "@/lib/email";
import { adminTool, type AgentContext } from "@/lib/mcp/agent";
import { done, refuse } from "@/lib/mcp/tools";

// Who's in the workspace, as an admin's agent manages it: the same operations
// as the members page (features/members/members.ts), scoped to their workspace.

const id = z.string().min(1).max(64);

const MEMBER = {
  id: true,
  role: true,
  status: true,
  user: { select: { id: true, name: true, email: true } },
} as const;

type StoredMember = { id: string; role: string; status: string; user: { id: string; name: string; email: string } };

const memberView = (member: StoredMember) => ({
  memberId: member.id,
  userId: member.user.id,
  name: member.user.name,
  email: member.user.email,
  role: member.role,
  status: member.status,
});

const MEMBER_REFUSALS: Record<Extract<MemberResult, { ok: false }>["reason"], string> = {
  notFound: "There's no such member or invitation in this workspace. Call list_members or list_invitations.",
  self: "An admin can't reject themselves.",
  lastAdmin: "The workspace would be left without an admin. Make someone else an admin first.",
  alreadyMember: "That person is already an active member.",
};

const refuseMember = (result: Extract<MemberResult, { ok: false }>) =>
  refuse(result.reason, MEMBER_REFUSALS[result.reason]);

/** The member as they stand after a change, or why the change didn't happen. */
async function settle(context: AgentContext, result: MemberResult, memberId: string) {
  if (!result.ok) return refuseMember(result);
  const member = await context.db.workspaceMember.findFirst({
    where: { id: memberId, workspaceId: context.workspaceId },
    select: MEMBER,
  });
  return done({ member: member && memberView(member) });
}

export const listMembersTool = adminTool({
  name: "list_members",
  title: "List members",
  description:
    "Everyone in the workspace, in the order they joined, with their role (ADMIN or MEMBER) and status: ACTIVE, PENDING (asked to join) or REJECTED.",
  effect: "read",
  input: z.object({}),
  run: async (context) => {
    const members = await context.db.workspaceMember.findMany({
      where: { workspaceId: context.workspaceId },
      orderBy: { createdAt: "asc" },
      select: MEMBER,
    });
    return done({ members: members.map(memberView) });
  },
});

export const approveMemberTool = adminTool({
  name: "approve_member",
  title: "Approve a member",
  description: "Lets in someone who asked to join, or who was rejected before.",
  effect: "write",
  input: z.object({ memberId: id }),
  run: async (context, { memberId }) =>
    settle(context, await approveMember(context.db, context.workspaceId, memberId), memberId),
});

export const rejectMemberTool = adminTool({
  name: "reject_member",
  title: "Reject a member",
  description:
    "Turns away someone who asked to join, or takes an active member's access away. Their hours stay. Ask the person first.",
  effect: "destructive",
  input: z.object({
    memberId: id,
    confirmedByUser: z.literal(true).describe("True only after the person said yes to this."),
  }),
  run: async (context, { memberId }) =>
    settle(context, await rejectMember(context.db, context.workspaceId, memberId, context.userId), memberId),
});

export const setMemberRoleTool = adminTool({
  name: "set_member_role",
  title: "Change a member's role",
  description: "Makes a member an ADMIN, or a MEMBER. The workspace always keeps at least one admin.",
  effect: "write",
  input: z.object({ memberId: id, role: z.enum(WORKSPACE_ROLES) }),
  run: async (context, { memberId, role }) =>
    settle(context, await setMemberRole(context.db, context.workspaceId, memberId, role), memberId),
});

export const inviteMemberTool = adminTool({
  name: "invite_member",
  title: "Invite someone",
  description:
    "Pre-approves a Google account's email, optionally with the projects the person joins and their role on each. They get in when they sign in with Google; no email is sent. Inviting the same email again replaces the invitation.",
  effect: "write",
  input: z.object({
    email: inviteSchema.shape.email,
    role: z.enum(WORKSPACE_ROLES),
    projects: z
      .array(z.object({ projectId: id, role: z.enum(INVITED_PROJECT_ROLES) }))
      .max(100)
      .default([])
      .describe("Projects they join, each as TRACKER or VIEWER."),
  }),
  run: async (context, { email, role, projects }) => {
    const result = await inviteToWorkspace(context.db, {
      workspaceId: context.workspaceId,
      invitedById: context.userId,
      email,
      role,
      projects,
      adminEmails: parseEmailList(process.env.ADMIN_EMAILS),
    });
    return result.ok ? done({ invited: email }) : refuseMember(result);
  },
});

export const listInvitationsTool = adminTool({
  name: "list_invitations",
  title: "List invitations",
  description: "Invitations nobody has used yet, newest first, with the projects each one includes.",
  effect: "read",
  input: z.object({}),
  run: async (context) => {
    const invitations = await context.db.invitation.findMany({
      where: { workspaceId: context.workspaceId, acceptedAt: null },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        email: true,
        role: true,
        projects: {
          orderBy: { project: { name: "asc" } },
          select: { role: true, project: { select: { id: true, name: true } } },
        },
      },
    });
    return done({
      invitations: invitations.map((invitation) => ({
        ...invitation,
        projects: invitation.projects.map(({ role, project }) => ({ projectId: project.id, name: project.name, role })),
      })),
    });
  },
});

export const revokeInvitationTool = adminTool({
  name: "revoke_invitation",
  title: "Revoke an invitation",
  description: "Withdraws an invitation nobody has used yet.",
  effect: "write",
  input: z.object({ invitationId: id }),
  run: async (context, { invitationId }) => {
    const result = await revokeInvitation(context.db, context.workspaceId, invitationId);
    return result.ok ? done({ revoked: invitationId }) : refuseMember(result);
  },
});

export const memberTools = [
  listMembersTool,
  approveMemberTool,
  rejectMemberTool,
  setMemberRoleTool,
  inviteMemberTool,
  listInvitationsTool,
  revokeInvitationTool,
];
