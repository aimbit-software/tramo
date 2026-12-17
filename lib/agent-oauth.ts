import "server-only";

import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { mcp } from "@better-auth/mcp";
import { jwt } from "better-auth/plugins";

/**
 * The Better Auth plugins that let AI agents in over OAuth, to the MCP server
 * at `resource`. Better Auth becomes the authorization server and signs access
 * tokens with keys it keeps in the database (jwt). Any MCP client can register
 * on its own, by dynamic registration or by a client ID metadata document
 * (cimd); its person still has to sign in and approve it on /consent.
 */
export function agentOAuth(resource: string) {
  return [
    jwt(),
    mcp({
      loginPage: "/sign-in",
      consentPage: "/consent",
      resource,
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      // Agents on the person's machine (Claude Code, Cursor, VS Code) register
      // with a localhost callback and no application type: that makes them
      // native clients, which web defaults would turn away.
      clientRegistrationDefaultApplicationType: "infer",
    }),
    cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
  ] as const;
}
