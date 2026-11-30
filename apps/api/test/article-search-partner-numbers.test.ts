import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "@navet/db";
import { buildApp } from "../src/app.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";

// Artikelsökningen (2026-11-30): suppliers' article numbers (article_suppliers)
// and customers' (customer_article_numbers) are searchable — the article
// register (ArticlePicker, the command palette) with `searchMatch` saying
// why, the stock balances, and the order lists on the order's own
// supplier/customer only. Through the real app; all data made up.

const authService = createAuthService(createAuthRepository(db), "unused", createAuditRepository(db));
const PASSWORD = "correcthorsebattery";
const TABLES = sql`TRUNCATE audit_log, sales_order_rows, sales_orders, customer_article_numbers, customer_prices, customers,
  purchase_order_rows, purchase_orders, article_suppliers, supplier_contacts, suppliers, stock_transactions, stock_locations,
  warehouses, articles, user_settings, users CASCADE`;

let app: ReturnType<typeof buildApp>;
let cookie: string;

beforeAll(async () => {
  app = buildApp(db);
  await app.ready();
});
beforeEach(async () => {
  await db.execute(TABLES);
  const email = `sok-${crypto.randomUUID()}@example.com`;
  await authService.createUser({ email, password: PASSWORD, name: "Sökaren", role: "admin" });
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PASSWORD } });
  expect(res.statusCode).toBe(200);
  cookie = `session=${res.cookies.find((c) => c.name === "session")!.value}`;
});
afterAll(async () => {
  await app.close();
  await db.execute(TABLES);
});

async function call(method: "GET" | "POST", url: string, payload?: unknown) {
  const res = await app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { cookie, origin: "http://localhost" },
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });
  expect(res.statusCode, `${method} ${url}: ${res.body}`).toBeLessThan(300);
  return res.json();
}

// Two articles, two suppliers and two customers, each partner with its own
// number for the first article only.
async function setup() {
  const bult = await call("POST", "/articles", { articleNumber: "BLT-10", name: "Bult M10", type: "purchased", active: true });
  const mutter = await call("POST", "/articles", { articleNumber: "MTR-10", name: "Mutter M10", type: "purchased", active: true });
  const grossist = await call("POST", "/suppliers", { name: "Bultgrossisten AB", active: true });
  const skruvhuset = await call("POST", "/suppliers", { name: "Skruvhuset AB", active: true });
  await call("POST", `/articles/${bult.id}/suppliers`, { supplierId: grossist.id, supplierArticleNumber: "GR-4711", isPrimary: true });
  await call("POST", `/articles/${bult.id}/suppliers`, { supplierId: skruvhuset.id, supplierArticleNumber: "SH-9001" });
  const verkstad = await call("POST", "/customers", { name: "Verkstaden AB" });
  const smedja = await call("POST", "/customers", { name: "Smedjan AB" });
  await call("POST", `/customers/${verkstad.id}/article-numbers`, { articleId: bult.id, customerArticleNumber: "VK-77" });
  await call("POST", `/customers/${smedja.id}/article-numbers`, { articleId: bult.id, customerArticleNumber: "SM-55" });
  return { bult, mutter, grossist, skruvhuset, verkstad, smedja };
}

const numbers = (page: { rows: { articleNumber: string }[] }) => page.rows.map((r) => r.articleNumber).sort();

describe("article search on suppliers' and customers' article numbers", () => {
  it("finds the article in the register on any supplier's or customer's number, and says why", async () => {
    const { grossist, verkstad } = await setup();
    const bySupplier = await call("GET", "/articles?search=4711");
    expect(bySupplier).toMatchObject({ total: 1, rows: [{ articleNumber: "BLT-10" }] });
    expect(bySupplier.rows[0].searchMatch).toEqual({ kind: "supplier", number: "GR-4711", partner: grossist.name });
    expect(numbers(await call("GET", "/articles?search=sh-9001"))).toEqual(["BLT-10"]);

    const byCustomer = await call("GET", "/articles?search=VK-77");
    expect(byCustomer.rows[0].searchMatch).toEqual({ kind: "customer", number: "VK-77", partner: verkstad.name });

    // Our own number or the benämning: no searchMatch, both articles found on "M10".
    const own = await call("GET", "/articles?search=M10");
    expect(numbers(own)).toEqual(["BLT-10", "MTR-10"]);
    expect(own.rows.every((r: { searchMatch: unknown }) => r.searchMatch === null)).toBe(true);
    // Without a search the field is not there at all.
    expect((await call("GET", "/articles")).rows[0]).not.toHaveProperty("searchMatch");
    expect((await call("GET", "/articles?search=ingenting-alls")).total).toBe(0);
  });

  it("the huvudleverantör's number is the one named when several suppliers match", async () => {
    const { bult, grossist } = await setup();
    // A second supplier whose name sorts first also has "4711" in its number.
    const aaa = await call("POST", "/suppliers", { name: "AAA Järn AB", active: true });
    await call("POST", `/articles/${bult.id}/suppliers`, { supplierId: aaa.id, supplierArticleNumber: "AJ-4711" });
    const both = await call("GET", "/articles?search=4711");
    expect(both.total).toBe(1);
    expect(both.rows[0].searchMatch).toEqual({ kind: "supplier", number: "GR-4711", partner: grossist.name });
  });

  it("finds the balance in Saldon on a partner's number", async () => {
    const { bult, mutter } = await setup();
    await call("POST", "/stock/transactions", { articleId: bult.id, quantityDelta: 5 });
    await call("POST", "/stock/transactions", { articleId: mutter.id, quantityDelta: 7 });
    expect(numbers(await call("GET", "/stock/balances?search=GR-4711"))).toEqual(["BLT-10"]);
    expect(numbers(await call("GET", "/stock/balances?search=SM-55"))).toEqual(["BLT-10"]);
  });

  it("finds a purchase order on its own supplier's article number only", async () => {
    const { bult, grossist, skruvhuset } = await setup();
    const atGrossist = await call("POST", "/purchase-orders", { supplierId: grossist.id });
    await call("POST", `/purchase-orders/${atGrossist.id}/rows`, { articleId: bult.id, quantity: 10, unitPrice: 2 });
    const atSkruvhuset = await call("POST", "/purchase-orders", { supplierId: skruvhuset.id });
    await call("POST", `/purchase-orders/${atSkruvhuset.id}/rows`, { articleId: bult.id, quantity: 10, unitPrice: 2 });

    const hits = await call("GET", "/purchase-orders?search=GR-4711");
    expect(hits.rows.map((r: { id: string }) => r.id)).toEqual([atGrossist.id]);
    expect((await call("GET", "/purchase-orders?search=SH-9001")).rows.map((r: { id: string }) => r.id)).toEqual([atSkruvhuset.id]);
    // Our own article number still finds both.
    expect((await call("GET", "/purchase-orders?search=BLT-10")).total).toBe(2);
  });

  it("finds a sales order on its own customer's article number only", async () => {
    const { bult, verkstad, smedja } = await setup();
    const forVerkstad = await call("POST", "/quotes", { customerId: verkstad.id, confirm: true, rows: [{ articleId: bult.id, quantity: 2, unitPrice: 100 }] });
    const forSmedja = await call("POST", "/quotes", { customerId: smedja.id, confirm: true, rows: [{ articleId: bult.id, quantity: 2, unitPrice: 100 }] });

    const hits = await call("GET", "/sales-orders?search=VK-77");
    expect(hits.rows.map((r: { id: string }) => r.id)).toEqual([forVerkstad.order.id]);
    expect((await call("GET", "/sales-orders?search=SM-55")).rows.map((r: { id: string }) => r.id)).toEqual([forSmedja.order.id]);
    expect((await call("GET", "/sales-orders?search=BLT-10")).total).toBe(2);
  });
});
