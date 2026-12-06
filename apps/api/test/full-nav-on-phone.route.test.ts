import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { auditLog, db, users } from "@navet/db";
import { buildApp } from "../src/app.js";

// Mobildelen (2026-12-06, migration 0245): "Får öppna hela Nav på telefonen"
// is users.full_nav_on_phone — off by default, set by an admin under System →
// Användare, carried on the session user (/auth/me) for the web's proxy and
// in the user register. The web enforces it; the API only stores and shows it.
// "Får öppna hela Nav på surfplattan" (migration 0246) is its twin for a
// tablet: off for a new account, but ticked for every account that existed
// when the tablet got the mobile part (nothing changed for them).

const TRUNCATE = sql`TRUNCATE audit_log, user_settings, users CASCADE`;
const PASSWORD = "ett-tillräckligt-långt-lösenord";

let app: ReturnType<typeof buildApp>;
let admin: string;

const cookieOf = (res: { cookies: { name: string; value: string }[] }) => res.cookies.map((c) => `${c.name}=${c.value}`).join("; ");

async function login(email: string) {
  return cookieOf(await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PASSWORD } }));
}

const call = (method: string, url: string, cookie: string, payload?: unknown) =>
  app.inject({ method: method as never, url: `/api/v1${url}`, headers: { cookie }, ...(payload === undefined ? {} : { payload: payload as never }) });

beforeEach(async () => {
  await db.execute(TRUNCATE);
  app = buildApp();
  await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: { email: "admin@example.com", password: PASSWORD, name: "Admin", setupCode: app.setup.code.code },
  });
  admin = await login("admin@example.com");
});

afterEach(async () => {
  await app.close();
});

describe("Får öppna hela Nav på telefonen", () => {
  it("is off for a new account and for the bootstrap admin", async () => {
    expect((await call("GET", "/auth/me", admin)).json().fullNavOnPhone).toBe(false);
    const created = await call("POST", "/auth/users", admin, { email: "a@example.com", password: PASSWORD, name: "A", role: "user" });
    expect(created.statusCode).toBe(201);
    expect(created.json().fullNavOnPhone).toBe(false);
    expect((await call("GET", "/auth/me", await login("a@example.com"))).json().fullNavOnPhone).toBe(false);
  });

  it("is set on create and changed by an admin, shown on the session and in the register, and logged", async () => {
    const created = await call("POST", "/auth/users", admin, {
      email: "b@example.com",
      password: PASSWORD,
      name: "B",
      role: "user",
      fullNavOnPhone: true,
    });
    expect(created.json().fullNavOnPhone).toBe(true);
    const id = created.json().id as string;
    const user = await login("b@example.com");
    expect((await call("GET", "/auth/me", user)).json().fullNavOnPhone).toBe(true);

    const patched = await call("PATCH", `/auth/users/${id}`, admin, { fullNavOnPhone: false });
    expect(patched.statusCode).toBe(200);
    expect(patched.json().fullNavOnPhone).toBe(false);
    // The next request already sees it (verifyToken reads the row).
    expect((await call("GET", "/auth/me", user)).json().fullNavOnPhone).toBe(false);
    const listed = (await call("GET", "/auth/users", admin)).json() as { id: string; fullNavOnPhone: boolean }[];
    expect(listed.find((u) => u.id === id)?.fullNavOnPhone).toBe(false);

    const [log] = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityType, "user"), eq(auditLog.action, "updated")));
    expect(log?.detail).toMatchObject({ changedFields: ["fullNavOnPhone"], fullNavOnPhone: { before: true, after: false } });
  });

  it("goes with any role, administrators too", async () => {
    const res = await call("POST", "/auth/users", admin, {
      email: "c@example.com",
      password: PASSWORD,
      name: "C",
      role: "admin",
      fullNavOnPhone: true,
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().fullNavOnPhone).toBe(true);
  });

  it("is a boolean or nothing", async () => {
    const res = await call("POST", "/auth/users", admin, {
      email: "d@example.com",
      password: PASSWORD,
      name: "D",
      role: "user",
      fullNavOnPhone: "ja",
    });
    expect(res.statusCode).toBe(400);
  });

  it("an account can't give it to itself", async () => {
    const created = await call("POST", "/auth/users", admin, { email: "e@example.com", password: PASSWORD, name: "E", role: "user" });
    const user = await login("e@example.com");
    const res = await call("PATCH", `/auth/users/${created.json().id as string}`, user, { fullNavOnPhone: true });
    expect(res.statusCode).toBe(403);
    // Nor through the own settings.
    const settings = await call("PATCH", "/me/settings", user, { fullNavOnPhone: true });
    expect(settings.statusCode).toBe(400);
    expect((await call("GET", "/auth/me", user)).json().fullNavOnPhone).toBe(false);
  });
});

describe("Får öppna hela Nav på surfplattan", () => {
  it("is off for a new account and set and changed by an admin, on the session and logged", async () => {
    const plain = await call("POST", "/auth/users", admin, { email: "t@example.com", password: PASSWORD, name: "T", role: "user" });
    expect(plain.json()).toMatchObject({ fullNavOnPhone: false, fullNavOnTablet: false });

    const created = await call("POST", "/auth/users", admin, {
      email: "u@example.com",
      password: PASSWORD,
      name: "U",
      role: "user",
      fullNavOnTablet: true,
    });
    expect(created.json()).toMatchObject({ fullNavOnPhone: false, fullNavOnTablet: true });
    const id = created.json().id as string;
    const user = await login("u@example.com");
    expect((await call("GET", "/auth/me", user)).json().fullNavOnTablet).toBe(true);

    const patched = await call("PATCH", `/auth/users/${id}`, admin, { fullNavOnTablet: false });
    expect(patched.json().fullNavOnTablet).toBe(false);
    expect((await call("GET", "/auth/me", user)).json().fullNavOnTablet).toBe(false);
    const listed = (await call("GET", "/auth/users", admin)).json() as { id: string; fullNavOnTablet: boolean }[];
    expect(listed.find((u) => u.id === id)?.fullNavOnTablet).toBe(false);
    const [log] = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityType, "user"), eq(auditLog.action, "updated")));
    expect(log?.detail).toMatchObject({ changedFields: ["fullNavOnTablet"], fullNavOnTablet: { before: true, after: false } });

    // Not the account's own to give.
    expect((await call("PATCH", `/auth/users/${id}`, user, { fullNavOnTablet: true })).statusCode).toBe(403);
    expect((await call("PATCH", "/me/settings", user, { fullNavOnTablet: true })).statusCode).toBe(400);
  });

  // The migration's backfill, run again: every account that exists is ticked.
  it("migration 0246 ticks it for the accounts that exist", async () => {
    await call("POST", "/auth/users", admin, { email: "v@example.com", password: PASSWORD, name: "V", role: "user" });
    expect((await db.select({ tablet: users.fullNavOnTablet }).from(users)).map((u) => u.tablet)).toEqual([false, false]);
    const migration = readFileSync(new URL("../../../packages/db/drizzle/0246_full_nav_on_tablet.sql", import.meta.url), "utf8");
    const backfill = migration.split("--> statement-breakpoint").map((s) => s.trim()).find((s) => s.startsWith("UPDATE"));
    expect(backfill).toBe('UPDATE "users" SET "full_nav_on_tablet" = true;');
    await db.execute(sql.raw(backfill!));
    expect((await db.select({ tablet: users.fullNavOnTablet }).from(users)).map((u) => u.tablet)).toEqual([true, true]);
  });
});
