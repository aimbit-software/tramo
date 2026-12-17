import "server-only";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";

// Better Auth's OAuth provider tells a missing list ("no limit") from an empty
// one ("none"). Prisma can't write NULL into a list, so the lists that may be
// missing are JSON columns (see prisma/schema.prisma), and this hands Prisma the
// NULL it asks JSON columns for when Better Auth writes a plain null.
const NULLABLE_LISTS: Partial<Record<Prisma.ModelName, readonly string[]>> = {
  OauthClient: ["scopes", "contacts", "postLogoutRedirectUris", "grantTypes", "responseTypes"],
  OauthResource: ["allowedScopes"],
  OauthRefreshToken: ["resources", "requestedUserInfoClaims"],
  OauthAccessToken: ["resources", "requestedUserInfoClaims"],
  OauthConsent: ["resources", "requestedUserInfoClaims"],
};

type Row = Record<string, unknown>;

function withDbNulls(data: unknown, fields: readonly string[]): unknown {
  if (Array.isArray(data)) return data.map((row) => withDbNulls(row, fields));
  if (!data || typeof data !== "object") return data;
  const row: Row = { ...(data as Row) };
  for (const field of fields) {
    if (row[field] === null) row[field] = Prisma.DbNull;
  }
  return row;
}

/** The database client for Better Auth's adapter (lib/auth.ts). */
export function oauthStore(prisma: PrismaClient) {
  return prisma.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, args, query }) {
          const fields = NULLABLE_LISTS[model];
          if (!fields) return query(args);
          const next = { ...(args as Row) };
          for (const key of ["data", "create", "update"] as const) {
            if (key in next) next[key] = withDbNulls(next[key], fields);
          }
          return query(next as typeof args);
        },
      },
    },
  });
}
