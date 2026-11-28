import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { customerPayments, customers, db, invoices, priceLists, salesOrders, shipments } from "@navet/db";
import { buildApp } from "../src/app.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";

// Sortering (Nav som program 2, förslag 4) for the sales lists: kundorder,
// offerter, kunder, fakturor, öppna poster, betalningar, prislistor and
// försändelser. See list-sort.test.ts for the rules; made-up data, plain
// ASCII names (the test database sorts in the C collation).

const authService = createAuthService(createAuthRepository(db), "unused", createAuditRepository(db));
const PASSWORD = "correcthorsebattery";
const TRUNCATE = sql`TRUNCATE shipments, customer_payments, invoices, sales_orders, price_lists, customers, user_settings, users, audit_log CASCADE`;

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

async function column(url: string, field: string) {
  const res = await get(url);
  expect(res.statusCode, url).toBe(200);
  return (res.json() as { rows: Record<string, unknown>[] }).rows.map((r) => r[field]);
}

async function seedCustomers() {
  const [b, a, c] = await db
    .insert(customers)
    .values([
      { customerNumber: "K1", name: "Beta Kund AB", city: "Umea", currency: "SEK" },
      { customerNumber: "K2", name: "Alfa Kund AB", city: "Malmo", currency: "EUR" },
      { customerNumber: "K3", name: "Gamma Kund AB", city: null, currency: "SEK" },
    ])
    .returning();
  return { b: b!, a: a!, c: c! };
}

// Every key of a list, both ways, answers 200 (catches a SQL error in an
// expression), and an unknown key is a 400.
async function everyKeyWorks(path: string, keys: string[]) {
  for (const key of keys) {
    for (const value of [key, `-${key}`]) expect([value, (await get(`${path}?sort=${value}`)).statusCode]).toEqual([value, 200]);
  }
  for (const bad of ["nope", "-", "--" + keys[0]]) {
    expect([bad, (await get(`${path}?sort=${encodeURIComponent(bad)}`)).statusCode]).toEqual([bad, 400]);
  }
}

describe("GET /customers?sort=", () => {
  it("sorts both ways, an empty value last, and the export takes the sort", async () => {
    await seedCustomers();
    expect(await column("/customers", "customerNumber")).toEqual(["K2", "K1", "K3"]);
    expect(await column("/customers?sort=customerNumber", "customerNumber")).toEqual(["K1", "K2", "K3"]);
    expect(await column("/customers?sort=-customerNumber", "customerNumber")).toEqual(["K3", "K2", "K1"]);
    expect(await column("/customers?sort=city", "customerNumber")).toEqual(["K2", "K1", "K3"]);
    expect(await column("/customers?sort=-city", "customerNumber")).toEqual(["K1", "K2", "K3"]);
    expect((await get("/customers/csv?sort=-name")).statusCode).toBe(200);
    await everyKeyWorks("/customers", ["customerNumber", "name", "city", "currency", "active"]);
  });
});

describe("GET /sales-orders?sort=", () => {
  it("sorts kundorder and offerter on a column and keeps sort=delivery", async () => {
    const { b, a, c } = await seedCustomers();
    await db.insert(salesOrders).values([
      { orderNumber: "KO-1", customerId: b.id, status: "confirmed", expectedDeliveryDate: "2026-12-10" },
      { orderNumber: "KO-2", customerId: a.id, status: "quote", expectedDeliveryDate: null },
      { orderNumber: "KO-3", customerId: c.id, status: "confirmed", expectedDeliveryDate: "2026-12-01" },
    ]);
    expect(await column("/sales-orders", "orderNumber")).toEqual(["KO-3", "KO-2", "KO-1"]);
    expect(await column("/sales-orders?sort=customerName", "orderNumber")).toEqual(["KO-2", "KO-1", "KO-3"]);
    expect(await column("/sales-orders?sort=-customerName", "orderNumber")).toEqual(["KO-3", "KO-1", "KO-2"]);
    expect(await column("/sales-orders?sort=orderNumber", "orderNumber")).toEqual(["KO-1", "KO-2", "KO-3"]);
    expect(await column("/sales-orders?sort=delivery", "orderNumber")).toEqual(["KO-3", "KO-1", "KO-2"]);
    expect(await column("/sales-orders?sort=-delivery", "orderNumber")).toEqual(["KO-1", "KO-3", "KO-2"]);
    expect(await column("/sales-orders?sort=-customerName&kind=order", "orderNumber")).toEqual(["KO-3", "KO-1"]);
    expect((await get("/sales-orders/csv?sort=-customerName")).statusCode).toBe(200);
    await everyKeyWorks("/sales-orders", ["orderNumber", "displayNumber", "customerName", "status", "currency", "delivery", "quoteValidUntil"]);
  });
});

describe("GET /invoices?sort=", () => {
  it("sorts on a column, the customer name being the COALESCE the list shows", async () => {
    const { b, a, c } = await seedCustomers();
    await db.insert(invoices).values([
      { customerId: b.id, invoiceNumber: "FA-1" },
      { customerId: a.id, invoiceNumber: "FA-2" },
      { customerId: c.id, invoiceNumber: null, customerName: "Aaa Snapshot AB" },
    ]);
    const numbers = (q: string) => column(`/invoices${q}`, "invoiceNumber");
    expect(await numbers("?sort=customerName")).toEqual([null, "FA-2", "FA-1"]);
    expect(await numbers("?sort=-customerName")).toEqual(["FA-1", "FA-2", null]);
    expect(await numbers("?sort=invoiceNumber")).toEqual(["FA-1", "FA-2", null]);
    expect(await numbers("?sort=-invoiceNumber")).toEqual(["FA-2", "FA-1", null]);
    expect((await get("/invoices/csv?sort=-amount")).statusCode).toBe(200);
    await everyKeyWorks("/invoices", ["invoiceNumber", "type", "customerName", "invoiceDate", "dueDate", "amount", "status", "einvoiceStatus"]);
  });
});

describe("GET /open-invoices?sort=", () => {
  it("every key answers both ways (an aggregated list: no seeding of rows and payments)", async () => {
    await everyKeyWorks("/open-invoices", [
      "invoiceNumber",
      "customerName",
      "type",
      "dueDate",
      "grossAmount",
      "openAmount",
      "openAmountSek",
      "reminderCount",
    ]);
    expect((await get("/open-invoices/csv?sort=-openAmount")).statusCode).toBe(200);
  });
});

describe("GET /payments?sort=", () => {
  it("sorts on a column and on Registrerad/Makulerad", async () => {
    const { b, a } = await seedCustomers();
    const base = { bankAccountNumber: "1930", currency: "SEK" } as const;
    await db.insert(customerPayments).values([
      { ...base, paymentNumber: "BET-1", customerId: b.id, paymentDate: "2026-11-01", amount: "300.00", amountSek: "300.00" },
      { ...base, paymentNumber: "BET-2", customerId: a.id, paymentDate: "2026-11-02", amount: "100.00", amountSek: "100.00", cancelledAt: new Date() },
      { ...base, paymentNumber: "BET-3", customerId: b.id, paymentDate: "2026-11-03", amount: "200.00", amountSek: "200.00" },
    ]);
    const numbers = (q: string) => column(`/payments${q}`, "paymentNumber");
    expect(await numbers("?sort=amount")).toEqual(["BET-2", "BET-3", "BET-1"]);
    expect(await numbers("?sort=-amount")).toEqual(["BET-1", "BET-3", "BET-2"]);
    // Equal names keep the list order, which is a tie here (one insert, one timestamp): look at the first row.
    expect((await numbers("?sort=customerName"))[0]).toBe("BET-2");
    expect((await numbers("?sort=-status"))[0]).toBe("BET-2");
    expect((await numbers("?sort=status")).at(-1)).toBe("BET-2");
    expect((await get("/payments/csv?sort=-amount")).statusCode).toBe(200);
    await everyKeyWorks("/payments", [
      "paymentNumber",
      "paymentDate",
      "customerName",
      "amount",
      "amountSek",
      "bankAccountNumber",
      "verificationDisplayNumber",
      "status",
    ]);
  });
});

describe("GET /price-lists?sort=", () => {
  it("sorts on a column and the derived row count", async () => {
    await db.insert(priceLists).values([
      { code: "P1", name: "Beta lista", currency: "SEK" },
      { code: "P2", name: "Alfa lista", currency: "EUR" },
    ]);
    expect(await column("/price-lists", "code")).toEqual(["P1", "P2"]);
    expect(await column("/price-lists?sort=name", "code")).toEqual(["P2", "P1"]);
    expect(await column("/price-lists?sort=-code", "code")).toEqual(["P2", "P1"]);
    expect(await column("/price-lists?sort=-rowCount", "code")).toEqual(["P1", "P2"]);
    expect((await get("/price-lists/csv?sort=-name")).statusCode).toBe(200);
    await everyKeyWorks("/price-lists", ["code", "name", "description", "currency", "rowCount"]);
  });
});

describe("GET /shipments?sort=", () => {
  it("sorts on a column, both ways", async () => {
    const { b, a } = await seedCustomers();
    const base = { recipientName: "Mottagare", pickupDate: "2026-12-01", pickupFrom: "08:00", pickupTo: "16:00" };
    await db.insert(shipments).values([
      { ...base, shipmentNumber: "FS-1", customerId: b.id, status: "booked", trackingNumber: "T2" },
      { ...base, shipmentNumber: "FS-2", customerId: a.id, status: "draft", trackingNumber: "T1" },
      { ...base, shipmentNumber: "FS-3", customerId: b.id, status: "draft", trackingNumber: null },
    ]);
    const numbers = (q: string) => column(`/shipments${q}`, "shipmentNumber");
    expect((await numbers("?sort=customerName"))[0]).toBe("FS-2");
    expect((await numbers("?sort=-customerName")).at(-1)).toBe("FS-2");
    expect(await numbers("?sort=trackingNumber")).toEqual(["FS-2", "FS-1", "FS-3"]);
    expect(await numbers("?sort=-trackingNumber")).toEqual(["FS-1", "FS-2", "FS-3"]);
    expect((await numbers("?sort=status")).at(-1)).toBe("FS-1");
    await everyKeyWorks("/shipments", ["shipmentNumber", "customerName", "deliveryNumbers", "carrier", "trackingNumber", "pickupDate", "status", "tracking"]);
  });
});
