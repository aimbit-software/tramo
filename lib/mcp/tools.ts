import { McpServer, type CallToolResult, type ToolAnnotations } from "@modelcontextprotocol/server";
import type { z } from "zod";

// Tools an AI agent calls over MCP (Model Context Protocol), apart from what
// they're about: each one is a schema for its input and a function of who's
// asking. The server built here gives every call the same context, resolved
// once per request, and answers in the shape MCP clients read.

/** What a tool hands back: data, or a refusal the agent can explain to its person. */
export type ToolOutcome =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string; message: string };

export const done = (data: Record<string, unknown>): ToolOutcome => ({ ok: true, data });

/** `error` is a stable key for programs; `message` is written for the agent to read. */
export const refuse = (error: string, message: string): ToolOutcome & { ok: false } => ({ ok: false, error, message });

/** What a tool does to the data, so a client can ask before it runs a change. */
export type ToolEffect = "read" | "write" | "destructive";

export type ToolDefinition<Context, Input extends z.ZodObject> = {
  name: string;
  title: string;
  /** What it's for and when to call it: the agent decides from this alone. */
  description: string;
  effect: ToolEffect;
  input: Input;
  run: (context: Context, input: z.output<Input>) => Promise<ToolOutcome>;
};

export type Tool<Context> = Omit<ToolDefinition<Context, z.ZodObject>, "run"> & {
  run: (context: Context, input: never) => Promise<ToolOutcome>;
};

/** Defines tools for one kind of context: `const tool = toolFor<Context>()`. */
export const toolFor =
  <Context>() =>
  <Input extends z.ZodObject>(definition: ToolDefinition<Context, Input>): Tool<Context> =>
    definition;

// Every tool here acts on Tramo's own data and nothing outside it.
const ANNOTATIONS: Record<ToolEffect, ToolAnnotations> = {
  read: { readOnlyHint: true, openWorldHint: false },
  write: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  destructive: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
};

const UNEXPECTED = refuse("unexpected", "Something went wrong on Tramo's side. Try again in a moment.");

function toResult(outcome: ToolOutcome): CallToolResult {
  if (!outcome.ok) {
    return {
      isError: true,
      content: [{ type: "text", text: `${outcome.message} (${outcome.error})` }],
      structuredContent: { error: outcome.error, message: outcome.message },
    };
  }
  // Through JSON and back, so dates travel as ISO strings in both forms.
  const text = JSON.stringify(outcome.data);
  return { content: [{ type: "text", text }], structuredContent: JSON.parse(text) };
}

export type ToolServerOptions<Context> = {
  name: string;
  version: string;
  /** Read by the agent before anything else: how to use the tools together. */
  instructions: string;
  tools: readonly Tool<Context>[];
  /** Who's asking, read once per request; null when they may not use the tools. */
  context: () => Promise<Context | null>;
  /** The answer to every call when `context` comes back null. */
  noAccess: ToolOutcome & { ok: false };
};

/** An MCP server for one request, with `tools` bound to whoever made it. */
export function createToolServer<Context>(options: ToolServerOptions<Context>): McpServer {
  const server = new McpServer({ name: options.name, version: options.version }, { instructions: options.instructions });

  let asking: Promise<Context | null> | undefined;
  const context = () => (asking ??= options.context());

  for (const tool of options.tools) {
    server.registerTool(
      tool.name,
      { title: tool.title, description: tool.description, inputSchema: tool.input, annotations: ANNOTATIONS[tool.effect] },
      async (input) => {
        try {
          const who = await context();
          return toResult(who ? await tool.run(who, input as never) : options.noAccess);
        } catch (error) {
          // The agent gets a plain refusal; the details stay in the server's logs.
          console.error(`MCP tool ${tool.name} failed`, error);
          return toResult(UNEXPECTED);
        }
      },
    );
  }

  return server;
}
