# Connect an AI agent to Tramo

Tramo runs an MCP server, so an AI agent (Claude Code, Claude, Cursor, VS Code, any MCP client) can track your time while you work. It signs in as you, through Google, and gets exactly your access: what you can see and change in the app, it can, and nothing else.

## Quick path

1. Copy the server address from **Settings → Agentes de IA**: `https://<your Tramo>/api/mcp`.
2. Add it to your agent (see [the table below](#per-client-setup)).
3. The first call opens a browser: sign in with Google and approve the agent on Tramo's consent screen.
4. Paste [the instructions](#instructions-for-your-agent) into your agent so it tracks on its own.

## Per-client setup

| Client | How |
| --- | --- |
| Claude Code | `claude mcp add --transport http tramo https://<your Tramo>/api/mcp`, then `/mcp` to sign in |
| Claude (web and desktop) | Settings → Connectors → Add custom connector, paste the address |
| Cursor | In `~/.cursor/mcp.json`: `{ "mcpServers": { "tramo": { "url": "https://<your Tramo>/api/mcp" } } }` |
| VS Code | In `.vscode/mcp.json`: `{ "servers": { "tramo": { "type": "http", "url": "https://<your Tramo>/api/mcp" } } }` |
| Anything else | Any client that speaks MCP over HTTP with OAuth: give it the address |

Settings shows the same snippets with your address filled in, each with a copy button.

## Instructions for your agent

Settings has these in Spanish, ready to copy. Paste them where your agent reads standing instructions (for Claude Code, `CLAUDE.md`):

> Track my working hours in Tramo through its MCP server. When we start, call whoami to see my projects and whether a timer is running. When I start working on something, ask me before starting the timer, telling me the project, the team task (if any) and the description you'll use. When I finish, ask me before stopping it, telling me how long it ran. Never start or stop the timer without my confirmation. If I worked on something without the timer, offer to log it with log_time.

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
