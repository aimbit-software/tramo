import "server-only";

import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";

import { reconcileAccess } from "@/lib/access/onboarding";
import { agentOAuth } from "@/lib/agent-oauth";
import { prisma } from "@/lib/db";
import { parseEmailList } from "@/lib/email";
import { oauthStore } from "@/lib/oauth-store";

/**
 * Where AI agents reach the app over MCP (app/api/mcp/route.ts). Tokens are
 * issued for this address alone, so it has to be the deployed one: it comes
 * from BETTER_AUTH_URL, like every other URL Better Auth hands out.
 */
export const MCP_RESOURCE = `${(process.env.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/+$/, "")}/api/mcp`;

// BETTER_AUTH_SECRET and BETTER_AUTH_URL are read from the environment.
export const auth = betterAuth({
  database: prismaAdapter(oauthStore(prisma), { provider: "postgresql" }),
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID as string,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET as string,
      prompt: "select_account",
    },
  },
  session: {
    // Sessions live in the database. This signed cookie saves one query per
    // request for 5 minutes; access decisions bypass it (see lib/dal.ts).
    cookieCache: { enabled: true, maxAge: 5 * 60 },
  },
  user: {
    additionalFields: {
      // The person's IANA zone, for days and weeks. It rides in the session
      // so pages don't query for it; `input: false` keeps clients from
      // writing it through Better Auth's endpoints.
      timeZone: { type: "string", required: false, input: false },
      // The saved theme (Settings), so a new device renders it without a flash.
      palette: { type: "string", required: false, input: false },
      themeMode: { type: "string", required: false, input: false },
    },
  },
  databaseHooks: {
    session: {
      create: {
        // Every sign-in reconciles workspace access: ADMIN_EMAILS, open
        // invitations and access requests (see lib/access/plan.ts). A failure
        // here must not block signing in: the person lands on the pending page,
        // which can retry.
        after: async (session) => {
          try {
            const user = await prisma.user.findUnique({
              where: { id: session.userId },
              select: { id: true, email: true },
            });
            if (user) {
              await reconcileAccess(prisma, user, parseEmailList(process.env.ADMIN_EMAILS));
            }
          } catch (error) {
            console.error("Access reconciliation failed on sign-in", error);
          }
        },
      },
    },
  },
  plugins: [
    // AI agents sign in as the person who lets them in (see lib/agent-oauth.ts).
    ...agentOAuth(MCP_RESOURCE),
    // Must stay last: it's what lets a Server Action set the session cookie.
    nextCookies(),
  ],
});
