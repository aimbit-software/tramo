import "server-only";

import { z } from "zod";

import { workspaceNameSchema } from "@/features/workspace/schema";
import { renameWorkspace } from "@/features/workspace/workspace";
import { adminTool } from "@/lib/mcp/agent";
import { done, refuse } from "@/lib/mcp/tools";

export const renameWorkspaceTool = adminTool({
  name: "rename_workspace",
  title: "Rename the workspace",
  description: "Renames the workspace everyone in it sees.",
  effect: "write",
  input: z.object({ name: workspaceNameSchema.shape.name.describe("Up to 60 characters.") }),
  run: async (context, { name }) => {
    const result = await renameWorkspace(context.db, context.workspaceId, name);
    return result.ok
      ? done({ workspace: { id: context.workspaceId, name } })
      : refuse("notFound", "The workspace is gone.");
  },
});

export const workspaceTools = [renameWorkspaceTool];
