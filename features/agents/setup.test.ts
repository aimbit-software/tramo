import { describe, expect, it } from "vitest";

import { agentSetups, selfSetups } from "@/features/agents/setup";

const URL = "https://tramo.example/api/mcp";

const codeOf = (id: string) => agentSetups(URL).find((setup) => setup.id === id)?.code;

describe("agentSetups", () => {
  it("gives terminal agents a command that adds the server", () => {
    expect(codeOf("claudeCode")).toBe("claude mcp add --transport http tramo https://tramo.example/api/mcp");
    expect(codeOf("codex")).toBe("codex mcp add tramo --url https://tramo.example/api/mcp");
    expect(codeOf("gemini")).toBe("gemini mcp add --transport http --scope user tramo https://tramo.example/api/mcp");
  });

  it("gives editors a config file that points to the server", () => {
    const configOf = (id: string) => JSON.parse(codeOf(id)!);

    expect(configOf("cursor")).toEqual({ mcpServers: { tramo: { url: URL } } });
    expect(configOf("vscode")).toEqual({ servers: { tramo: { type: "http", url: URL } } });
    expect(configOf("antigravity")).toEqual({ mcpServers: { tramo: { serverUrl: URL } } });
  });

  it("gives apps with connectors the address itself", () => {
    expect(codeOf("claudeApp")).toBe(URL);
  });
});

describe("selfSetups", () => {
  it("tells an agent, in one line per client, how to add the server to itself", () => {
    const setups = selfSetups(URL);

    expect(setups.map((setup) => setup.id)).toEqual(["claudeCode", "codex", "gemini", "antigravity", "cursor", "vscode"]);
    for (const setup of setups) {
      expect(setup.setup).toContain(URL);
      expect(setup.setup).not.toContain("\n");
    }
    expect(setups.find((setup) => setup.id === "cursor")?.setup).toBe(
      '~/.cursor/mcp.json → {"mcpServers":{"tramo":{"url":"https://tramo.example/api/mcp"}}}',
    );
  });

  it("says how each terminal agent signs in", () => {
    const loginOf = (id: string) => selfSetups(URL).find((setup) => setup.id === id)?.login;

    expect(loginOf("claudeCode")).toBe("/mcp");
    expect(loginOf("codex")).toBe("codex mcp login tramo");
    expect(loginOf("gemini")).toBe("/mcp auth tramo");
    expect(loginOf("cursor")).toBeUndefined();
  });
});
