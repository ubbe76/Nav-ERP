import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { articles, db, stockBatches, stockCountSessions, stockLocations, stockTransactions, units, warehouses } from "@navet/db";
import {
  listAbcQuerySchema,
  listArticlesQuerySchema,
  listStockBalancesQuerySchema,
  listStockBatchesQuerySchema,
  listStockCountsQuerySchema,
  listStockLocationRegisterQuerySchema,
  listStockTransactionsQuerySchema,
} from "@navet/shared";
import { buildApp } from "../src/app.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";
import { allowMultipleWarehouses } from "./helpers/warehouses.js";

// Sortering (Nav som program 2, förslag 4) on the lager lists: ?sort=<key> /
// -<key> (sortParam → listSortOrder) on Inventering, Saldon, Spårbarhet,
// Lagerplatser, Transaktioner and the article register; the ABC analysis
// sorts in memory after the shares are counted. Made-up data, ASCII names
// (the test database sorts in the C collation).

allowMultipleWarehouses();

const authService = createAuthService(createAuthRepository(db), "unused", createAuditRepository(db));
const PASSWORD = "correcthorsebattery";
const TRUNCATE = sql`TRUNCATE stock_transactions, stock_batches, stock_count_rows, stock_count_sessions, stock_locations, warehouses, bom_components, configurator_templates, articles, user_settings, users, audit_log CASCADE`;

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

async function names<T extends Record<string, unknown>>(url: string, field: keyof T & string) {
  const res = await get(url);
  expect(res.statusCode).toBe(200);
  return (res.json() as { rows: T[] }).rows.map((r) => String(r[field]));
}

async function seed() {
  await db.insert(units).values({ code: "st", name: "Styck" }).onConflictDoNothing();
  const [unit] = await db.select().from(units).where(sql`code = 'st'`);
  const [w1, w2] = await db
    .insert(warehouses)
    .values([{ name: "Wb Main" }, { name: "Wa Second" }])
    .returning();
  const [l1, l2, l3] = await db
    .insert(stockLocations)
    .values([
      { warehouseId: w1!.id, name: "B1", fixed: true },
      { warehouseId: w1!.id, name: "A1", fixed: false },
      { warehouseId: w2!.id, name: "C1", fixed: true },
    ])
    .returning();
  const [a1, a2, a3] = await db
    .insert(articles)
    .values([
      { articleNumber: "S-1", name: "Gamma bolt", type: "purchased", unitId: unit!.id },
      { articleNumber: "S-2", name: "Alfa nut", type: "manufactured", unitId: unit!.id },
      { articleNumber: "S-3", name: "Beta plate", type: "purchased", unitId: unit!.id },
    ] as never)
    .returning();
  return { l: [l1!, l2!, l3!], a: [a1!, a2!, a3!], unitId: unit!.id };
}

async function seedMovements(s: Awaited<ReturnType<typeof seed>>) {
  const day = (offset: number) => new Date(Date.now() - offset * 86_400_000);
  await db.insert(stockTransactions).values([
    { articleId: s.a[0]!.id, locationId: s.l[0]!.id, quantityDelta: "5", transactionType: "inventory_adjustment", createdAt: day(60) },
    { articleId: s.a[1]!.id, locationId: s.l[1]!.id, quantityDelta: "20", transactionType: "inventory_adjustment", createdAt: day(59) },
    { articleId: s.a[2]!.id, locationId: s.l[2]!.id, quantityDelta: "10", transactionType: "inventory_adjustment", createdAt: day(58) },
    // Consumption for the ABC list: S-1 uses 3, S-2 uses 9, S-3 uses 6.
    { articleId: s.a[0]!.id, locationId: s.l[0]!.id, quantityDelta: "-3", transactionType: "sales_delivery", createdAt: day(40) },
    { articleId: s.a[1]!.id, locationId: s.l[1]!.id, quantityDelta: "-9", transactionType: "sales_delivery", createdAt: day(40) },
    { articleId: s.a[2]!.id, locationId: s.l[2]!.id, quantityDelta: "-6", transactionType: "sales_delivery", createdAt: day(40) },
  ] as never);
}

describe("lager lists ?sort=", () => {
  it("Lagerplatser: sorts on name and fixed both ways, refuses an unknown key, the export takes it", async () => {
    await seed();
    const url = "/stock/locations/register";
    expect(await names(url, "name")).toEqual(["C1", "A1", "B1"]); // Wa Second first, then Wb Main (A1, B1)
    expect(await names(`${url}?sort=name`, "name")).toEqual(["A1", "B1", "C1"]);
    expect(await names(`${url}?sort=-name`, "name")).toEqual(["C1", "B1", "A1"]);
    // fixed: false < true; equal values keep the list's own order.
    expect(await names(`${url}?sort=fixed`, "name")).toEqual(["A1", "C1", "B1"]);
    expect((await get(`${url}?sort=nope`)).statusCode).toBe(400);
    expect((await get(`${url}/csv?sort=-name`)).statusCode).toBe(200);
  });

  it("Saldon: sorts on article number, name and balance", async () => {
    const s = await seed();
    await seedMovements(s);
    const url = "/stock/balances";
    expect(await names(`${url}?sort=-articleNumber`, "articleNumber")).toEqual(["S-3", "S-2", "S-1"]);
    expect(await names(`${url}?sort=articleName`, "articleNumber")).toEqual(["S-2", "S-3", "S-1"]);
    // Balances: S-1 2, S-2 11, S-3 4.
    expect(await names(`${url}?sort=quantityOnHand`, "articleNumber")).toEqual(["S-1", "S-3", "S-2"]);
    expect(await names(`${url}?sort=-quantityOnHand`, "articleNumber")).toEqual(["S-2", "S-3", "S-1"]);
    expect((await get(`${url}?sort=nope`)).statusCode).toBe(400);
    expect((await get(`${url}/csv?sort=-quantityOnHand`)).statusCode).toBe(200);
    // Every row carries an id for the fetch-on-scroll list.
    expect(((await get(url)).json() as { rows: { id: string }[] }).rows.every((r) => r.id)).toBe(true);
  });

  it("Transaktioner: sorts on quantity and article, refuses an unknown key", async () => {
    const s = await seed();
    await seedMovements(s);
    const url = "/stock/transactions";
    const first = async (q: string) => {
      const res = await get(`${url}?${q}`);
      expect(res.statusCode).toBe(200);
      return (res.json() as { rows: { quantityDelta: string }[] }).rows.map((r) => Number(r.quantityDelta));
    };
    expect(await first("sort=quantityDelta")).toEqual([-9, -6, -3, 5, 10, 20]);
    expect(await first("sort=-quantityDelta")).toEqual([20, 10, 5, -3, -6, -9]);
    expect(await names(`${url}?sort=articleNumber&limit=2`, "articleNumber")).toEqual(["S-1", "S-1"]);
    expect((await get(`${url}?sort=value`)).statusCode).toBe(400);
    expect((await get(`${url}/csv?sort=-date`)).statusCode).toBe(200);
  });

  it("Inventering: sorts on number and status", async () => {
    const s = await seed();
    await db.insert(stockCountSessions).values([
      { countNumber: "INV-2", locationId: s.l[0]!.id, status: "posted", blocksTransactions: false },
      { countNumber: "INV-1", locationId: s.l[1]!.id, status: "open", blocksTransactions: false },
      { countNumber: "INV-3", locationId: s.l[2]!.id, status: "cancelled", blocksTransactions: false },
    ] as never);
    const url = "/stock-counts";
    expect(await names(`${url}?sort=countNumber`, "countNumber")).toEqual(["INV-1", "INV-2", "INV-3"]);
    expect(await names(`${url}?sort=-countNumber`, "countNumber")).toEqual(["INV-3", "INV-2", "INV-1"]);
    // The status enum's order (open, posted, cancelled), not the letters'.
    expect(await names(`${url}?sort=status`, "countNumber")).toEqual(["INV-1", "INV-2", "INV-3"]);
    expect((await get(`${url}?sort=nope`)).statusCode).toBe(400);
    expect((await get(`${url}/csv?sort=-createdAt`)).statusCode).toBe(200);
  });

  it("Spårbarhet: sorts on batch number and balance", async () => {
    const s = await seed();
    const [b1, b2] = await db
      .insert(stockBatches)
      .values([
        { articleId: s.a[0]!.id, batchNumber: "B-200", origin: "manual" },
        { articleId: s.a[0]!.id, batchNumber: "B-100", origin: "manual" },
      ] as never)
      .returning();
    await db.insert(stockTransactions).values([
      { articleId: s.a[0]!.id, locationId: s.l[0]!.id, quantityDelta: "7", transactionType: "inventory_adjustment", batchId: b1!.id },
      { articleId: s.a[0]!.id, locationId: s.l[0]!.id, quantityDelta: "3", transactionType: "inventory_adjustment", batchId: b2!.id },
    ] as never);
    const url = "/stock/batches";
    expect(await names(`${url}?sort=batchNumber`, "batchNumber")).toEqual(["B-100", "B-200"]);
    expect(await names(`${url}?sort=-quantity`, "batchNumber")).toEqual(["B-200", "B-100"]);
    expect(await names(`${url}?sort=quantity`, "batchNumber")).toEqual(["B-100", "B-200"]);
    expect((await get(`${url}?sort=nope`)).statusCode).toBe(400);
  });

  it("Artikelregister: sorts on name and type, refuses the ABC class and the cost", async () => {
    await seed();
    const url = "/articles";
    expect(await names(url, "articleNumber")).toEqual(["S-1", "S-2", "S-3"]);
    expect(await names(`${url}?sort=name`, "articleNumber")).toEqual(["S-2", "S-3", "S-1"]);
    expect(await names(`${url}?sort=-name`, "articleNumber")).toEqual(["S-1", "S-3", "S-2"]);
    // type enum order, equal values in article-number order.
    const byType = await names(`${url}?sort=type`, "articleNumber");
    expect(byType).toHaveLength(3);
    for (const bad of ["abcClass", "standardCost"]) expect((await get(`${url}?sort=${bad}`)).statusCode).toBe(400);
    expect((await get(`${url}/csv?sort=-name`)).statusCode).toBe(200);
  });

  it("ABC-analys: sorts in memory before the slice, the shares stay the whole set's", async () => {
    const s = await seed();
    await seedMovements(s);
    const url = "/planning/abc";
    // Default: value descending needs prices; with no standard cost every value is 0, so the order is article number.
    expect(await names(`${url}?sort=-consumed`, "articleNumber")).toEqual(["S-2", "S-3", "S-1"]);
    expect(await names(`${url}?sort=consumed`, "articleNumber")).toEqual(["S-1", "S-3", "S-2"]);
    expect(await names(`${url}?sort=name&limit=1&offset=1`, "articleNumber")).toEqual(["S-3"]);
    const page = (await get(`${url}?sort=-consumed&limit=1`)).json() as { rows: { id: string }[]; total: number };
    expect(page.total).toBe(3);
    expect(page.rows[0]!.id).toBeTruthy();
    expect((await get(`${url}?sort=value`)).statusCode).toBe(400);
    expect((await get(`${url}/csv?sort=-name`)).statusCode).toBe(200);
  });

  // Every key both ways is a query the database runs — an ORDER BY on an
  // expression the list's query cannot sort by fails even on empty data.
  it("every key of every list, both ways, runs on the filled lists", async () => {
    const s = await seed();
    await seedMovements(s);
    const lists = [
      ["/stock-counts", listStockCountsQuerySchema],
      ["/stock/balances", listStockBalancesQuerySchema],
      ["/stock/batches", listStockBatchesQuerySchema],
      ["/stock/locations/register", listStockLocationRegisterQuerySchema],
      ["/stock/transactions", listStockTransactionsQuerySchema],
      ["/articles", listArticlesQuerySchema],
      ["/planning/abc", listAbcQuerySchema],
    ] as const;
    for (const [url, schema] of lists) {
      const keys = (schema.shape.sort.unwrap() as unknown as { options: string[] }).options;
      expect(keys.length).toBeGreaterThan(0);
      for (const key of keys) expect([url, key, (await get(`${url}?sort=${key}`)).statusCode]).toEqual([url, key, 200]);
    }
  });
});
