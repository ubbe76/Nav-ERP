import { fileURLToPath } from "node:url";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db, permissionGroups, userSettings } from "@navet/db";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";

// Migration 0249 (Inköpsförslag och Tillverkningsförslag, 2026-12-12): what
// users saved for the old Behovsberäkning — favorites, open tabs, the list's
// columns/sort/filter — and the groups' default favorites follow to
// Tillverkningsförslag. The suite's database is already past 0249, so the
// file's own statements are run again on rows written the old way (they only
// touch rows that still name the old path).
const MIGRATIONS_FOLDER = fileURLToPath(new URL("../../../packages/db/drizzle", import.meta.url));
const OLD = "/tillverkning/behovsberakning";
const NEW = "/tillverkning/tillverkningsforslag";

async function runMigration() {
  const migration = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER }).find((m) =>
    m.sql.some((s) => s.includes('"/tillverkning/behovsberakning'))
  );
  expect(migration).toBeDefined();
  for (const statement of migration!.sql) await db.execute(sql.raw(statement));
}

const authRepo = createAuthRepository(db);

describe("migration 0249 — Behovsberäkning blir Tillverkningsförslag", () => {
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE user_settings, users CASCADE`);
  });

  it("moves favorites, open tabs and the list's settings; leaves everything else alone", async () => {
    const user = await authRepo.create({ email: `rename-${crypto.randomUUID()}@example.com`, passwordHash: "not-a-real-hash", name: "Planerare", role: "user" });
    const favorites = [
      { href: `${OLD}?latest=late`, title: "Behovsberäkning" },
      { href: OLD, title: "Mina förslag" },
      { href: "/tillverkning/belaggning", title: "Beläggning" },
    ];
    const tabs = { tabs: [{ href: OLD, title: "Behovsberäkning" }, { href: "/inkop/ordrar", title: "Inköpsorder" }], active: 0 };
    const columns = { [OLD]: { hidden: ["leadTime"], widths: {}, sort: "latest" }, "/inkop/ordrar": { hidden: [], widths: {} } };
    await db.insert(userSettings).values([
      { userId: user.id, key: "favorites", value: JSON.stringify(favorites) },
      { userId: user.id, key: "open_tabs", value: JSON.stringify(tabs) },
      { userId: user.id, key: "list_columns", value: JSON.stringify(columns) },
      // Another key that happens to hold the text is not touched.
      { userId: user.id, key: "overview_cards", value: JSON.stringify([OLD]) },
    ]);
    const [group] = await db
      .insert(permissionGroups)
      // The migrations seed groups of their own: this one is removed again below.
      .values({ code: `PLAN${process.pid}`.slice(0, 20), name: "Planering", permissions: ["tillverkning"], defaultFavorites: [{ href: OLD, title: "Behovsberäkning" }] })
      .returning();

    await runMigration();

    const rows = new Map(
      (await db.select().from(userSettings).where(eq(userSettings.userId, user.id))).map((r) => [r.key, JSON.parse(r.value)])
    );
    expect(rows.get("favorites")).toEqual([
      { href: `${NEW}?latest=late`, title: "Tillverkningsförslag" },
      // A name of the user's own stays.
      { href: NEW, title: "Mina förslag" },
      { href: "/tillverkning/belaggning", title: "Beläggning" },
    ]);
    expect(rows.get("open_tabs")).toEqual({ tabs: [{ href: NEW, title: "Tillverkningsförslag" }, { href: "/inkop/ordrar", title: "Inköpsorder" }], active: 0 });
    expect(rows.get("list_columns")).toEqual({ [NEW]: { hidden: ["leadTime"], widths: {}, sort: "latest" }, "/inkop/ordrar": { hidden: [], widths: {} } });
    expect(rows.get("overview_cards")).toEqual([OLD]);
    const [after] = await db.select().from(permissionGroups).where(eq(permissionGroups.id, group!.id));
    expect(after!.defaultFavorites).toEqual([{ href: NEW, title: "Tillverkningsförslag" }]);
    await db.delete(permissionGroups).where(eq(permissionGroups.id, group!.id));

    // Run again: nothing left to move.
    await runMigration();
    const again = await db.select().from(userSettings).where(eq(userSettings.userId, user.id));
    expect(new Map(again.map((r) => [r.key, JSON.parse(r.value)])).get("favorites")).toEqual(rows.get("favorites"));
  });
});
