import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { adminTool, type AgentContext } from "@/lib/mcp/agent";
import { done } from "@/lib/mcp/tools";

const context = (isAdmin: boolean) => ({ isAdmin }) as AgentContext;

describe("adminTool", () => {
  it("runs for an admin", async () => {
    const tool = adminTool({
      name: "secret",
      title: "Secret",
      description: "For admins.",
      effect: "write",
      input: z.object({}),
      run: async () => done({ ran: true }),
    });

    expect(await tool.run(context(true), {} as never)).toEqual({ ok: true, data: { ran: true } });
  });

  it("refuses anyone else without running, and says so in its description", async () => {
    const run = vi.fn();
    const tool = adminTool({ name: "secret", title: "Secret", description: "For admins.", effect: "write", input: z.object({}), run });

    expect(await tool.run(context(false), {} as never)).toMatchObject({ ok: false, error: "adminOnly" });
    expect(run).not.toHaveBeenCalled();
    expect(tool.description).toBe("Admins only. For admins.");
  });
});
