import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { accounts, auditLog, db, emailLog, exchangeRates } from "@navet/db";
import { buildApp } from "../src/app.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";

// Sortering (Nav som program 2, förslag 4) for the office lists: ekonomi
// (anläggningar, kontoplan, valutakurser, verifikat), system (händelselogg,
// e-postlogg), tillverkningsordrar, tidrapporter and avvikelser. Lists with
// simple seeding get a real order check; every list's keys are run both ways
// on empty data (Postgres plans the ORDER BY, so a bad expression fails
// there) and an unknown key is a 400. Made-up data, ASCII names.

const authService = createAuthService(createAuthRepository(db), "unused", createAuditRepository(db));
const PASSWORD = "correcthorsebattery";
const TRUNCATE = sql`TRUNCATE accounts, exchange_rates, email_log, audit_log, user_settings, users CASCADE`;

let app: ReturnType<typeof buildApp>;
let cookie: string;

beforeAll(async () => {
  app = buildApp();
  await app.ready();
});
beforeEach(async () => {
  await db.execute(TRUNCATE);
  const email = `admin-${crypto.randomUUID()}@example.com`;
  await authService.createUser({ email, password: PASSWORD, name: "Admin", role: "admin" });
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PASSWORD } });
  cookie = `session=${res.cookies.find((c) => c.name === "session")!.value}`;
});
afterAll(async () => {
  await app.close();
  await db.execute(TRUNCATE);
});

const get = (url: string) => app.inject({ url: `/api/v1${url}`, headers: { cookie } });
const column = async (url: string, field: string) => {
  const res = await get(url);
  expect(res.statusCode).toBe(200);
  return (res.json() as { rows: Record<string, string>[] }).rows.map((r) => r[field]);
};

describe("sort on the office lists", () => {
  it("kontoplan: sorts on a column both ways and falls back to the number", async () => {
    await db.insert(accounts).values([
      { number: "1000", name: "Beta" },
      { number: "2000", name: "Alfa" },
      { number: "3000", name: "Gamma", active: false },
    ]);
    expect(await column("/accounts", "number")).toEqual(["1000", "2000"]);
    expect(await column("/accounts?sort=name", "name")).toEqual(["Alfa", "Beta"]);
    expect(await column("/accounts?sort=-name&includeInactive=true", "name")).toEqual(["Gamma", "Beta", "Alfa"]);
    expect(await column("/accounts?sort=-number", "number")).toEqual(["2000", "1000"]);
    expect((await get("/accounts/csv?sort=-name")).statusCode).toBe(200);
  });

  it("valutakurser: sorts on rate, default newest day first", async () => {
    await db.insert(exchangeRates).values([
      { currency: "EUR", date: "2026-01-01", rate: "11.5", source: "manual" },
      { currency: "USD", date: "2026-01-02", rate: "10.1", source: "manual" },
      { currency: "GBP", date: "2026-01-03", rate: "13.2", source: "manual" },
    ]);
    expect(await column("/exchange-rates/list", "currency")).toEqual(["GBP", "USD", "EUR"]);
    expect(await column("/exchange-rates/list?sort=rate", "currency")).toEqual(["USD", "EUR", "GBP"]);
    expect(await column("/exchange-rates/list?sort=-currency", "currency")).toEqual(["USD", "GBP", "EUR"]);
  });

  it("e-postlogg: sorts on the subject", async () => {
    await db.insert(emailLog).values([
      { documentType: "quote", recipient: "a@example.com", subject: "Bravo", status: "sent" },
      { documentType: "quote", recipient: "b@example.com", subject: "Alpha", status: "sent" },
    ]);
    expect(await column("/email-log?sort=subject", "subject")).toEqual(["Alpha", "Bravo"]);
    expect(await column("/email-log?sort=-subject", "subject")).toEqual(["Bravo", "Alpha"]);
    expect((await get("/email-log/csv?sort=-subject")).statusCode).toBe(200);
  });

  it("händelselogg: sorts on the action", async () => {
    await db.insert(auditLog).values([
      { entityType: "sorttest", entityId: "X1", action: "zeta" },
      { entityType: "sorttest", entityId: "X2", action: "alpha" },
    ]);
    expect(await column("/audit-log?entityType=sorttest&sort=action", "action")).toEqual(["alpha", "zeta"]);
    expect(await column("/audit-log?entityType=sorttest&sort=-entityId", "entityId")).toEqual(["X2", "X1"]);
    expect((await get("/audit-log/csv?sort=-action")).statusCode).toBe(200);
  });

  const LISTS: Record<string, { url: string; keys: string[]; csv?: boolean }> = {
    fixedAssets: {
      url: "/fixed-assets",
      keys: ["assetNumber", "name", "categoryName", "acquisitionDate", "acquisitionCost", "accumulated", "bookValue", "status"],
    },
    accounts: { url: "/accounts", keys: ["number", "name", "vatBox", "costCenter", "active"], csv: true },
    exchangeRates: { url: "/exchange-rates/list", keys: ["date", "currency", "rate", "source", "createdByName", "updatedAt"] },
    verifications: {
      url: "/verifications",
      keys: ["displayNumber", "date", "description", "seriesCode", "yearLabel", "status"],
      csv: true,
    },
    auditLog: { url: "/audit-log", keys: ["createdAt", "userName", "entityType", "entityId", "action"], csv: true },
    emailLog: { url: "/email-log", keys: ["createdAt", "documentType", "recipient", "subject", "status"], csv: true },
    manufacturingOrders: {
      url: "/manufacturing-orders",
      keys: ["orderNumber", "articleNumber", "quantity", "dueDate", "status"],
      csv: true,
    },
    timeReports: {
      url: "/time-reports",
      keys: ["employeeName", "manufacturingOrderNumber", "operationSequenceNo", "date", "hours", "kind", "source", "note"],
      csv: true,
    },
    deviations: {
      url: "/deviations",
      keys: [
        "deviationNumber",
        "reportedDate",
        "type",
        "title",
        "counterpartyName",
        "article",
        "reasonName",
        "responsibleUserName",
        "dueDate",
        "status",
      ],
      csv: true,
    },
  };

  for (const [name, list] of Object.entries(LISTS)) {
    it(`${name}: every key both ways answers 200, an unknown key 400`, async () => {
      for (const key of list.keys) {
        for (const sort of [key, `-${key}`]) {
          const res = await get(`${list.url}?sort=${sort}`);
          expect([sort, res.statusCode]).toEqual([sort, 200]);
        }
      }
      for (const bad of ["bogus", "-", "--" + list.keys[0]]) {
        expect([bad, (await get(`${list.url}?sort=${encodeURIComponent(bad)}`)).statusCode]).toEqual([bad, 400]);
      }
      if (list.csv) expect((await get(`${list.url}/csv?sort=-${list.keys[0]}`)).statusCode).toBe(200);
    });
  }

  it("tillverkningsordrar: `order` still works without sort", async () => {
    expect((await get("/manufacturing-orders?order=asc")).statusCode).toBe(200);
    expect((await get("/manufacturing-orders?order=asc&sort=-status")).statusCode).toBe(200);
  });
});
