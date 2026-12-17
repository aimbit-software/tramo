-- Better Auth's OAuth provider tells a missing list ("no limit") from an empty
-- one ("none"). Prisma reads a NULL text[] back as an empty list, so the lists
-- that may be missing move to jsonb, where NULL stays NULL. See lib/oauth-store.ts.

ALTER TABLE "OauthClient"
  ALTER COLUMN "scopes" TYPE JSONB USING to_jsonb("scopes"),
  ALTER COLUMN "contacts" TYPE JSONB USING to_jsonb("contacts"),
  ALTER COLUMN "postLogoutRedirectUris" TYPE JSONB USING to_jsonb("postLogoutRedirectUris"),
  ALTER COLUMN "grantTypes" TYPE JSONB USING to_jsonb("grantTypes"),
  ALTER COLUMN "responseTypes" TYPE JSONB USING to_jsonb("responseTypes");

ALTER TABLE "OauthResource"
  ALTER COLUMN "allowedScopes" TYPE JSONB USING to_jsonb("allowedScopes");

ALTER TABLE "OauthRefreshToken"
  ALTER COLUMN "resources" TYPE JSONB USING to_jsonb("resources"),
  ALTER COLUMN "requestedUserInfoClaims" TYPE JSONB USING to_jsonb("requestedUserInfoClaims");

ALTER TABLE "OauthAccessToken"
  ALTER COLUMN "resources" TYPE JSONB USING to_jsonb("resources"),
  ALTER COLUMN "requestedUserInfoClaims" TYPE JSONB USING to_jsonb("requestedUserInfoClaims");

ALTER TABLE "OauthConsent"
  ALTER COLUMN "resources" TYPE JSONB USING to_jsonb("resources"),
  ALTER COLUMN "requestedUserInfoClaims" TYPE JSONB USING to_jsonb("requestedUserInfoClaims");
