import { createMcpHandler } from "@modelcontextprotocol/server";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { createToolServer, done, refuse, toolFor, type Tool } from "@/lib/mcp/tools";

type Context = { name: string };

const tool = toolFor<Context>();

const greet = tool({
  name: "greet",
  title: "Greet",
  description: "Says hello to whoever asks.",
  effect: "read",
  input: z.object({ loud: z.boolean().default(false) }),
  run: async (context, { loud }) => done({ greeting: loud ? `HELLO ${context.name.toUpperCase()}` : `Hello ${context.name}` }),
});

const forget = tool({
  name: "forget",
  title: "Forget",
  description: "Forgets something for good.",
  effect: "destructive",
  input: z.object({ what: z.string() }),
  run: async (_context, { what }) => (what === "everything" ? refuse("tooMuch", "That's too much to forget.") : done({ forgot: what })),
});

const save = tool({
  name: "save",
  title: "Save",
  description: "Saves something.",
  effect: "write",
  input: z.object({}),
  run: async () => {
    throw new Error("connection refused at 10.0.0.3:5432");
  },
});

const NO_ACCESS = refuse("noAccess", "You can't use these tools yet.");

/** Serves `tools` the way /api/mcp does, and answers one JSON-RPC request. */
async function ask(
  tools: readonly Tool<Context>[],
  context: () => Promise<Context | null>,
  method: string,
  params?: Record<string, unknown>,
) {
  const handler = createMcpHandler(() =>
    createToolServer({ name: "test", version: "1.0.0", instructions: "Be kind.", tools, context, noAccess: NO_ACCESS }),
  );
  const response = await handler.fetch(
    new Request("http://localhost/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
  );
  const text = await response.text();
  const json = text.startsWith("{") ? text : text.split("\n").find((line) => line.startsWith("data: "))!.slice(6);
  return JSON.parse(json).result;
}

const ana = async () => ({ name: "Ana" });

describe("createToolServer", () => {
  it("lists every tool with its title, input and what it does to the data", async () => {
    const { tools } = await ask([greet, forget, save], ana, "tools/list");

    expect(tools.map((listed: { name: string }) => listed.name)).toEqual(["greet", "forget", "save"]);
    expect(tools[0]).toMatchObject({
      title: "Greet",
      description: "Says hello to whoever asks.",
      inputSchema: { type: "object", properties: { loud: { type: "boolean" } } },
      annotations: { readOnlyHint: true, openWorldHint: false },
    });
    expect(tools[1].annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(tools[2].annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
  });

  it("runs a tool as whoever asked and hands back its data", async () => {
    const result = await ask([greet], ana, "tools/call", { name: "greet", arguments: { loud: true } });

    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toEqual({ greeting: "HELLO ANA" });
    expect(JSON.parse(result.content[0].text)).toEqual({ greeting: "HELLO ANA" });
  });

  it("hands back dates as ISO strings", async () => {
    const stamp = tool({
      name: "stamp",
      title: "Stamp",
      description: "When.",
      effect: "read",
      input: z.object({}),
      run: async () => done({ at: new Date("2026-12-17T12:00:00Z") }),
    });

    const result = await ask([stamp], ana, "tools/call", { name: "stamp", arguments: {} });

    expect(result.structuredContent).toEqual({ at: "2026-12-17T12:00:00.000Z" });
  });

  it("doesn't run the tool for someone without access, and says why", async () => {
    const run = vi.fn();
    const watched = tool({ ...greet, name: "watched", run });

    const result = await ask([watched], async () => null, "tools/call", { name: "watched", arguments: {} });

    expect(run).not.toHaveBeenCalled();
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toEqual({ error: "noAccess", message: "You can't use these tools yet." });
  });

  it("turns a refusal into an error the agent can read", async () => {
    const result = await ask([forget], ana, "tools/call", { name: "forget", arguments: { what: "everything" } });

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toEqual({ error: "tooMuch", message: "That's too much to forget." });
    expect(result.content[0].text).toContain("That's too much to forget.");
  });

  it("keeps an unexpected failure's details to the server", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await ask([save], ana, "tools/call", { name: "save", arguments: {} });

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ error: "unexpected" });
    expect(JSON.stringify(result)).not.toContain("10.0.0.3");
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});
