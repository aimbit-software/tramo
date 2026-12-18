# Connect an AI agent to Tramo

Tramo runs an MCP server, so an AI agent (Claude Code, Claude, Codex, Gemini CLI, Antigravity, Cursor, VS Code, any MCP client) can track your time while you work. It signs in as you, through Google, and gets exactly your access: what you can see and change in the app, it can, and nothing else.

## Quick path

1. In **Settings → Agentes de IA**, copy [the prompt](#let-your-agent-set-itself-up) and paste it to your agent. It adds Tramo to its own MCP config.
2. Sign in when it tells you to: a browser opens, you sign in with Google and approve the agent on Tramo's consent screen.
3. That's it. The server tells the agent how to track: it asks you before it starts or stops the timer.

To set it up by hand instead, see [the table below](#per-client-setup).

## Per-client setup

| Client | How |
| --- | --- |
| Claude Code | `claude mcp add --transport http tramo https://<your Tramo>/api/mcp`, then `/mcp` to sign in |
| Claude (web and desktop) | Settings → Connectors → Add custom connector, paste the address |
| Codex (CLI, IDE extension, desktop app) | `codex mcp add tramo --url https://<your Tramo>/api/mcp`, then `codex mcp login tramo` to sign in |
| Gemini CLI | `gemini mcp add --transport http --scope user tramo https://<your Tramo>/api/mcp`, then `/mcp auth tramo` inside Gemini CLI |
| Antigravity | In `~/.gemini/config/mcp_config.json`: `{ "mcpServers": { "tramo": { "serverUrl": "https://<your Tramo>/api/mcp" } } }`, or `agy mcp add tramo https://<your Tramo>/api/mcp`. It signs in through a client ID metadata document and calls back to `https://antigravity.google/oauth-callback` |
| Cursor | In `~/.cursor/mcp.json`: `{ "mcpServers": { "tramo": { "url": "https://<your Tramo>/api/mcp" } } }` |
| VS Code | In `.vscode/mcp.json`: `{ "servers": { "tramo": { "type": "http", "url": "https://<your Tramo>/api/mcp" } } }` |
| Anything else | Any client that speaks MCP over HTTP with OAuth: give it the address |

Settings shows the same snippets with your address filled in, each with a copy button.

## Let your agent set itself up

Settings has a prompt, in Spanish, for any agent that doesn't have Tramo yet. It carries your server address and, for each client above, the command or config that adds it and the command that signs in. In English it reads:

> Connect to Tramo, my time tracker, as a remote MCP server. Address: `https://<your Tramo>/api/mcp`. It uses Streamable HTTP with OAuth: no keys or tokens needed.
>
> 1. Add it to your own MCP config, named `tramo`. Depending on which client you are: *(one line per client, as in the table above)*. If you're another client, add it as a remote MCP server over HTTP at that address. If you can't edit your config, tell me exactly what to do.
> 2. Walk me through signing in: I sign in with my Google account and approve the access on Tramo. If you need a restart to see the new tools, tell me.
> 3. Once connected, call `whoami` and tell me which account and workspace you're on.
>
> From then on, follow the server's instructions: always ask me before starting or stopping the timer.

The lines per client come from `selfSetups` in `features/agents/setup.ts`, the same source as the snippets.

## What the agent can do

| Area | Tools | Who |
| --- | --- | --- |
| Timer | `whoami`, `get_timer`, `start_timer`, `pause_timer`, `resume_timer`, `stop_timer` | Everyone |
| Blocks | `log_time`, `list_entries`, `update_entry`, `delete_entry` | Everyone, on their own blocks |
| Team tasks | `list_team_tasks`, `create_team_task` | Everyone who tracks time |
| Payments | `get_paid_summary`, `set_paid_range`, `set_entry_paid` | Everyone, on their own hours; admins on anyone's |
| Metrics | `get_metrics` | Everyone, on the projects they see |
| Admin | projects, members, invitations, `list_payable_people`, `rename_workspace` | Admins only |

`list_entries` filters by person, project, team task, days, text, and paid or unpaid, so "which of Ana's hours in March are still unpaid?" is one call.

## The rules it keeps

- **It asks first.** `start_timer`, `stop_timer`, `delete_entry`, `set_paid_range` and `reject_member` only run with `confirmedByUser: true`, and the server's instructions tell the agent to set it only after you said yes.
- **Times come from the server's clock**, never from the agent.
- **Your access is read on every call**, from the database: if an admin removes you or changes your role, your agents follow on their next call.
- **Approvals are per agent.** Each client registers on its own and you approve each one.

## How it works

| Piece | Where |
| --- | --- |
| OAuth authorization server (Better Auth: `jwt`, `mcp`, `cimd` plugins) | `lib/agent-oauth.ts`, wired in `lib/auth.ts` |
| Discovery (`/.well-known/oauth-protected-resource/api/mcp`, `/.well-known/oauth-authorization-server/api/auth`) | `app/.well-known/[...path]/route.ts` |
| Consent screen | `app/consent/page.tsx` |
| MCP endpoint and server | `app/api/mcp/route.ts`, `app/api/mcp/server.ts` |
| Tools, one module per feature | `features/*/agent-tools.ts`, `features/time/*-tools.ts` |
| Who the agent is | `getAgentContext` in `lib/dal.ts` |

Access tokens are issued for `${BETTER_AUTH_URL}/api/mcp` alone, so `BETTER_AUTH_URL` must be the deployed address.
