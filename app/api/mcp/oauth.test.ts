import { createHash } from "node:crypto";

import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { testUtils } from "better-auth/plugins";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { serveAgents } from "@/app/api/mcp/server";
import { loadAgentAccess } from "@/lib/access/agent";
import { agentOAuth } from "@/lib/agent-oauth";
import { oauthStore } from "@/lib/oauth-store";
import { createTestDb, createUser, type TestDb } from "@/lib/testing/db";

// What an MCP client like Claude Code goes through to call Tramo, end to end on
// a real database: register, send its person to sign in and approve, trade the
// code for a token, then call a tool with it.

const BASE = "http://localhost:3000";
const RESOURCE = `${BASE}/api/mcp`;
const CALLBACK = "http://localhost:33418/callback";
const VERIFIER = "a-code-verifier-long-enough-for-pkce-0123456789abcdef";
const CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url");

let db: TestDb;
let userId: string;

function makeAuth() {
  return betterAuth({
    baseURL: BASE,
    secret: "a-test-only-secret-that-is-long-enough-0123456789",
    database: prismaAdapter(oauthStore(db.prisma), { provider: "postgresql" }),
    plugins: [...agentOAuth(RESOURCE), testUtils()],
  });
}

let auth: ReturnType<typeof makeAuth>;

beforeAll(async () => {
  db = await createTestDb();
  userId = (await createUser(db, "ana@test.dev", "Ana")).id;
  await db.prisma.workspace.create({
    data: { name: "Studio", members: { create: { userId, role: "MEMBER", status: "ACTIVE" } } },
  });
  auth = makeAuth();
  // The resource server fetches the signing keys from its own app; here that
  // app is `auth`, in process.
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    return request.url.startsWith(BASE) ? auth.handler(request) : realFetch(input, init);
  });
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await db.close();
});

const json = (body: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

const serve = () =>
  serveAgents({
    auth,
    resource: RESOURCE,
    contextFor: async (id) => {
      const access = await loadAgentAccess(db.prisma, id);
      return access && { ...access, db: db.prisma, now: () => new Date() };
    },
  });

function callTool(token: string | null, name: string) {
  return serve()(
    new Request(RESOURCE, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: {} } }),
    }),
  );
}

async function signInAndApprove() {
  const registered = await auth.handler(
    new Request(
      `${BASE}/api/auth/oauth2/register`,
      json({ client_name: "Claude Code", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none" }),
    ),
  );
  expect(registered.status).toBe(201);
  const { client_id: clientId } = await registered.json();

  const { headers: session } = await (await auth.$context).test.login({ userId });
  const authorize = new URL(`${BASE}/api/auth/oauth2/authorize`);
  authorize.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: CALLBACK,
    code_challenge: CHALLENGE,
    code_challenge_method: "S256",
    state: "xyz",
    resource: RESOURCE,
    scope: "openid offline_access",
  }).toString();
  const asked = await auth.handler(new Request(authorize, { headers: session }));
  const consentPage = new URL(asked.headers.get("location") ?? (await asked.json()).url, BASE);
  expect(consentPage.pathname).toBe("/consent");

  const consented = await auth.handler(
    new Request(`${BASE}/api/auth/oauth2/consent`, {
      method: "POST",
      headers: { ...Object.fromEntries(session), "content-type": "application/json" },
      body: JSON.stringify({ accept: true, oauth_query: consentPage.search.slice(1) }),
    }),
  );
  const back = new URL((await consented.json()).url);
  expect(`${back.origin}${back.pathname}`).toBe(CALLBACK);

  const exchanged = await auth.handler(
    new Request(`${BASE}/api/auth/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: back.searchParams.get("code") ?? "",
        redirect_uri: CALLBACK,
        client_id: clientId,
        code_verifier: VERIFIER,
        resource: RESOURCE,
      }),
    }),
  );
  const tokens = await exchanged.json();
  expect(tokens).toMatchObject({ token_type: expect.stringMatching(/bearer/i) });
  return tokens.access_token as string;
}

async function result(response: Response) {
  const text = await response.text();
  const line = text.startsWith("{") ? text : text.split("\n").find((entry) => entry.startsWith("data: "))!.slice(6);
  return JSON.parse(line).result;
}

describe("an agent connecting over OAuth", () => {
  it("is turned away without a token, and told where to sign in", async () => {
    const response = await callTool(null, "whoami");

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain(
      `resource_metadata="${BASE}/.well-known/oauth-protected-resource/api/mcp"`,
    );
  });

  it("acts as the person who signed in and approved it", async () => {
    const token = await signInAndApprove();

    const response = await callTool(token, "whoami");

    expect(response.status).toBe(200);
    expect((await result(response)).structuredContent).toMatchObject({
      you: { name: "Ana", email: "ana@test.dev" },
      workspace: { name: "Studio" },
    });
  });
});
