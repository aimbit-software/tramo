import { describe, expect, it } from "vitest";

import { agentSetups } from "@/features/agents/setup";

const URL = "https://tramo.example/api/mcp";

describe("agentSetups", () => {
  it("gives Claude Code a command that adds the server", () => {
    expect(agentSetups(URL).find((setup) => setup.id === "claudeCode")).toEqual({
      id: "claudeCode",
      code: "claude mcp add --transport http tramo https://tramo.example/api/mcp",
    });
  });

  it("gives editors a config file that points to the server", () => {
    const configOf = (id: string) => JSON.parse(agentSetups(URL).find((setup) => setup.id === id)!.code);

    expect(configOf("cursor")).toEqual({ mcpServers: { tramo: { url: URL } } });
    expect(configOf("vscode")).toEqual({ servers: { tramo: { type: "http", url: URL } } });
  });

  it("gives apps with connectors the address itself", () => {
    expect(agentSetups(URL).find((setup) => setup.id === "claudeApp")?.code).toBe(URL);
  });
});
