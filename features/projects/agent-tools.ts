import "server-only";

import { z } from "zod";

import {
  assignToProject,
  createProject,
  removeFromProject,
  setProjectArchived,
  updateProject,
  type ProjectResult,
} from "@/features/projects/projects";
import { PROJECT_ROLES, projectNameSchema } from "@/features/projects/schema";
import { adminTool, type AgentContext } from "@/lib/mcp/agent";
import { done, refuse } from "@/lib/mcp/tools";
import { metricDefaults } from "@/lib/metric-views";
import { isProjectColor, PROJECT_COLORS } from "@/lib/project-colors";

// The projects board, as an admin's agent runs it: the same operations as the
// admin's buttons (features/projects/projects.ts), scoped to their workspace.

const id = z.string().min(1).max(64);

const PROJECT = {
  id: true,
  name: true,
  color: true,
  archivedAt: true,
  members: {
    orderBy: { user: { name: "asc" } },
    select: { role: true, user: { select: { id: true, name: true } } },
  },
} as const;

type StoredProject = {
  id: string;
  name: string;
  color: string;
  archivedAt: Date | null;
  members: { role: string; user: { id: string; name: string } }[];
};

const projectView = (project: StoredProject) => ({
  id: project.id,
  name: project.name,
  color: project.color,
  archived: project.archivedAt !== null,
  members: project.members.map((member) => ({ userId: member.user.id, name: member.user.name, role: member.role })),
});

async function readProject(context: AgentContext, where: { id: string } | { name: string }) {
  const project = await context.db.project.findFirst({
    where: { ...where, workspaceId: context.workspaceId },
    select: PROJECT,
  });
  return project && projectView(project);
}

const PROJECT_REFUSALS: Record<Extract<ProjectResult, { ok: false }>["reason"], string> = {
  notFound: "There's no such project in this workspace. Call list_projects.",
  nameTaken: "Another project already has that name.",
  notMember: "That person isn't an active member of the workspace. Call list_members.",
};

/** The project as it stands after a change, or why the change didn't happen. */
async function settle(context: AgentContext, result: ProjectResult, projectId: string) {
  if (!result.ok) return refuse(result.reason, PROJECT_REFUSALS[result.reason]);
  return done({ project: await readProject(context, { id: projectId }) });
}

export const listProjectsTool = adminTool({
  name: "list_projects",
  title: "List projects",
  description: "Every project in the workspace, archived ones too, with who's in each and their role.",
  effect: "read",
  input: z.object({}),
  run: async (context) => {
    const projects = await context.db.project.findMany({
      where: { workspaceId: context.workspaceId },
      orderBy: { name: "asc" },
      select: PROJECT,
    });
    return done({ projects: projects.map(projectView) });
  },
});

export const createProjectTool = adminTool({
  name: "create_project",
  title: "Create a project",
  description: "Creates a project with the next free color. Whoever creates it joins as a tracker.",
  effect: "write",
  input: z.object({ name: projectNameSchema.describe("Up to 60 characters, unique in the workspace.") }),
  run: async (context, { name }) => {
    const result = await createProject(context.db, {
      workspaceId: context.workspaceId,
      creatorId: context.userId,
      name,
    });
    if (!result.ok) return refuse(result.reason, PROJECT_REFUSALS[result.reason]);
    return done({ project: await readProject(context, { name }) });
  },
});

export const updateProjectTool = adminTool({
  name: "update_project",
  title: "Rename or recolor a project",
  description: "Changes a project's name or color. Whatever is left out stays as it is.",
  effect: "write",
  input: z.object({
    projectId: id,
    name: projectNameSchema.optional(),
    color: z.enum(PROJECT_COLORS).optional(),
  }),
  run: async (context, input) => {
    const stored = await context.db.project.findFirst({
      where: { id: input.projectId, workspaceId: context.workspaceId },
      select: { name: true, color: true, metricsRange: true, metricsLead: true },
    });
    if (!stored) return refuse("notFound", PROJECT_REFUSALS.notFound);

    // What its metrics open with stays as the admin set it.
    const { range, lead } = metricDefaults(stored);
    const result = await updateProject(context.db, context.workspaceId, input.projectId, {
      name: input.name ?? stored.name,
      color: input.color ?? (isProjectColor(stored.color) ? stored.color : PROJECT_COLORS[0]),
      metricsRange: range,
      metricsLead: lead,
    });
    return settle(context, result, input.projectId);
  },
});

export const setProjectArchivedTool = adminTool({
  name: "set_project_archived",
  title: "Archive a project",
  description:
    "Archives a project, or brings it back. An archived project keeps its hours but leaves pickers, and nobody logs time on it.",
  effect: "write",
  input: z.object({ projectId: id, archived: z.boolean() }),
  run: async (context, { projectId, archived }) =>
    settle(context, await setProjectArchived(context.db, context.workspaceId, projectId, archived), projectId),
});

export const assignToProjectTool = adminTool({
  name: "assign_to_project",
  title: "Add someone to a project",
  description:
    "Adds an active member to a project, or changes their role in it: TRACKER logs time there, VIEWER only sees its hours.",
  effect: "write",
  input: z.object({ projectId: id, userId: id, role: z.enum(PROJECT_ROLES) }),
  run: async (context, { projectId, userId, role }) =>
    settle(context, await assignToProject(context.db, context.workspaceId, projectId, userId, role), projectId),
});

export const removeFromProjectTool = adminTool({
  name: "remove_from_project",
  title: "Take someone off a project",
  description: "Takes a person off a project. Their hours there stay.",
  effect: "write",
  input: z.object({ projectId: id, userId: id }),
  run: async (context, { projectId, userId }) =>
    settle(context, await removeFromProject(context.db, context.workspaceId, projectId, userId), projectId),
});

export const projectTools = [
  listProjectsTool,
  createProjectTool,
  updateProjectTool,
  setProjectArchivedTool,
  assignToProjectTool,
  removeFromProjectTool,
];
