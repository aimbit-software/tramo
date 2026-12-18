// How to connect an AI agent to Tramo, per client: what to paste where. Pure,
// so the settings card and its tests agree. Every client signs in through the
// same OAuth flow the first time it calls the server (see lib/agent-oauth.ts).

export type AgentSetupId = "claudeCode" | "claudeApp" | "codex" | "gemini" | "antigravity" | "cursor" | "vscode";

export type AgentSetup = { id: AgentSetupId; code: string };

const json = (value: unknown) => JSON.stringify(value, null, 2);

/** Config files, per client: where they live and what goes in them. */
const configs = (mcpUrl: string) => ({
  antigravity: { file: "~/.gemini/config/mcp_config.json", value: { mcpServers: { tramo: { serverUrl: mcpUrl } } } },
  cursor: { file: "~/.cursor/mcp.json", value: { mcpServers: { tramo: { url: mcpUrl } } } },
  vscode: { file: ".vscode/mcp.json", value: { servers: { tramo: { type: "http", url: mcpUrl } } } },
});

/** Terminal commands, per client: one adds the server, the other signs in. */
const commands = (mcpUrl: string) => ({
  // Inside Claude Code, /mcp signs in.
  claudeCode: { add: `claude mcp add --transport http tramo ${mcpUrl}`, login: "/mcp" },
  // Shared by the Codex CLI, the IDE extension and the desktop app.
  codex: { add: `codex mcp add tramo --url ${mcpUrl}`, login: "codex mcp login tramo" },
  // User scope, so it works in every project; /mcp auth signs in inside Gemini CLI.
  gemini: { add: `gemini mcp add --transport http --scope user tramo ${mcpUrl}`, login: "/mcp auth tramo" },
});

/** What the settings card shows: one snippet per client. */
export function agentSetups(mcpUrl: string): AgentSetup[] {
  const command = commands(mcpUrl);
  const config = configs(mcpUrl);
  return [
    { id: "claudeCode", code: command.claudeCode.add },
    // Claude on the web or desktop: Settings → Connectors → Add custom connector.
    { id: "claudeApp", code: mcpUrl },
    { id: "codex", code: command.codex.add },
    { id: "gemini", code: command.gemini.add },
    { id: "antigravity", code: json(config.antigravity.value) },
    { id: "cursor", code: json(config.cursor.value) },
    { id: "vscode", code: json(config.vscode.value) },
  ];
}

export type SelfSetup = { id: AgentSetupId; setup: string; login?: string };

/**
 * For the prompt that has an agent set itself up: how each client adds the
 * server, on one line, and how it signs in when it has a command for that.
 * Claude's apps are left out: only their person can add a connector.
 */
export function selfSetups(mcpUrl: string): SelfSetup[] {
  const command = commands(mcpUrl);
  const config = configs(mcpUrl);
  const file = (id: keyof typeof config) => `${config[id].file} → ${JSON.stringify(config[id].value)}`;
  return [
    { id: "claudeCode", setup: command.claudeCode.add, login: command.claudeCode.login },
    { id: "codex", setup: command.codex.add, login: command.codex.login },
    { id: "gemini", setup: command.gemini.add, login: command.gemini.login },
    { id: "antigravity", setup: file("antigravity") },
    { id: "cursor", setup: file("cursor") },
    { id: "vscode", setup: file("vscode") },
  ];
}
