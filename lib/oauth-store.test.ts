import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { oauthStore } from "@/lib/oauth-store";
import { createTestDb, type TestDb } from "@/lib/testing/db";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(() => db.close());

const now = new Date("2026-12-17T12:00:00Z");
const resource = (id: string, allowedScopes: string[] | null) => ({
  id,
  identifier: `https://tramo.example/${id}`,
  name: id,
  allowedScopes,
  dpopBoundAccessTokensRequired: false,
  disabled: false,
  policyVersion: 1,
  createdAt: now,
  updatedAt: now,
});

describe("oauthStore", () => {
  // Better Auth reads a missing list as "no limit" and an empty one as "none".
  it("keeps a missing list apart from an empty one", async () => {
    const store = oauthStore(db.prisma);
    await store.oauthResource.create({ data: resource("open", null) as never });
    await store.oauthResource.create({ data: resource("closed", []) as never });

    const rows = await store.oauthResource.findMany({ orderBy: { id: "asc" } });

    expect(rows.map((row) => [row.id, row.allowedScopes])).toEqual([
      ["closed", []],
      ["open", null],
    ]);
  });

  it("stores lists as they come, and clears them on update", async () => {
    const store = oauthStore(db.prisma);
    await store.oauthResource.create({ data: resource("listed", ["read"]) as never });
    await store.oauthResource.update({ where: { id: "listed" }, data: { allowedScopes: null } as never });

    const row = await store.oauthResource.findUniqueOrThrow({ where: { id: "listed" } });

    expect(row.allowedScopes).toBeNull();
  });
});
