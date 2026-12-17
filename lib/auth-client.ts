import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { createAuthClient } from "better-auth/react";

// Same origin as the API, so no baseURL is needed. The OAuth plugin carries an
// agent's pending authorization through sign-in and consent (see lib/auth.ts).
export const authClient = createAuthClient({ plugins: [oauthProviderClient()] });
