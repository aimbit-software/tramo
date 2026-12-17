// How to connect an AI agent to Tramo, per client: what to paste where. Pure,
// so the settings card and its tests agree. Every client signs in through the
// same OAuth flow the first time it calls the server (see lib/auth.ts).

export type AgentSetupId = "claudeCode" | "claudeApp" | "cursor" | "vscode";

export type AgentSetup = { id: AgentSetupId; code: string };

const json = (value: unknown) => JSON.stringify(value, null, 2);

export function agentSetups(mcpUrl: string): AgentSetup[] {
  return [
    // In a terminal; then /mcp inside Claude Code signs in.
    { id: "claudeCode", code: `claude mcp add --transport http tramo ${mcpUrl}` },
    // Claude on the web or desktop: Settings → Connectors → Add custom connector.
    { id: "claudeApp", code: mcpUrl },
    // ~/.cursor/mcp.json
    { id: "cursor", code: json({ mcpServers: { tramo: { url: mcpUrl } } }) },
    // .vscode/mcp.json
    { id: "vscode", code: json({ servers: { tramo: { type: "http", url: mcpUrl } } }) },
  ];
}
