import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db, purchaseOrders, suppliers } from "@navet/db";
import { buildApp } from "../src/app.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";

// Sortering (Nav som program 2, förslag 4): a list's ?sort=<key>/-<key>
// (sortParam in shared list.ts → listSortOrder in the API). Equal values keep
// the list's own order and then the id, so a list read window by window
// (fetch-on-scroll) shows every row once. The inköpsorder list is the first
// list; the others have their own files (list-sort-*.test.ts). Made-up data,
// plain ASCII names (the test database sorts in the C collation).

const authService = createAuthService(createAuthRepository(db), "unused", createAuditRepository(db));
const PASSWORD = "correcthorsebattery";
const TRUNCATE = sql`TRUNCATE purchase_order_rows, purchase_orders, suppliers, user_settings, users, audit_log CASCADE`;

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

async function seedOrders() {
  const [b, a, c] = await db
    .insert(suppliers)
    .values([
      { supplierNumber: "L1", name: "Beta Steel AB" },
      { supplierNumber: "L2", name: "Alfa Bolts AB" },
      { supplierNumber: "L3", name: "Gamma Wheels AB" },
    ])
    .returning();
  await db.insert(purchaseOrders).values([
    { orderNumber: "IO-1", supplierId: b!.id, status: "draft", currency: "SEK", expectedDeliveryDate: "2026-12-10" },
    { orderNumber: "IO-2", supplierId: a!.id, status: "confirmed", currency: "EUR", expectedDeliveryDate: null },
    { orderNumber: "IO-3", supplierId: b!.id, status: "sent", currency: "SEK", expectedDeliveryDate: "2026-12-01" },
    { orderNumber: "IO-4", supplierId: c!.id, status: "draft", currency: "USD", expectedDeliveryDate: "2026-12-05" },
  ]);
}

const numbers = async (url: string) => {
  const res = await get(url);
  expect(res.statusCode).toBe(200);
  return (res.json() as { rows: { orderNumber: string }[] }).rows.map((r) => r.orderNumber);
};

describe("GET /purchase-orders?sort=", () => {
  it("sorts on a column both ways, equal values in the list's own order (newest number first)", async () => {
    await seedOrders();
    expect(await numbers("/purchase-orders")).toEqual(["IO-4", "IO-3", "IO-2", "IO-1"]);
    expect(await numbers("/purchase-orders?sort=supplierName")).toEqual(["IO-2", "IO-3", "IO-1", "IO-4"]);
    expect(await numbers("/purchase-orders?sort=-supplierName")).toEqual(["IO-4", "IO-3", "IO-1", "IO-2"]);
    expect(await numbers("/purchase-orders?sort=orderNumber")).toEqual(["IO-1", "IO-2", "IO-3", "IO-4"]);
    expect(await numbers("/purchase-orders?sort=currency")).toEqual(["IO-2", "IO-3", "IO-1", "IO-4"]);
    // A status sorts in the flow's order (the enum's), not by its letters.
    expect(await numbers("/purchase-orders?sort=status")).toEqual(["IO-4", "IO-1", "IO-3", "IO-2"]);
  });

  it("puts an empty value last both ways; delivery = Nästa leveransdatum, then the order number", async () => {
    await seedOrders();
    expect(await numbers("/purchase-orders?sort=delivery")).toEqual(["IO-3", "IO-4", "IO-1", "IO-2"]);
    expect(await numbers("/purchase-orders?sort=-delivery")).toEqual(["IO-1", "IO-4", "IO-3", "IO-2"]);
  });

  it("reads the same rows window by window as in one go", async () => {
    await seedOrders();
    const all = await numbers("/purchase-orders?sort=supplierName");
    const windows = [
      ...(await numbers("/purchase-orders?sort=supplierName&limit=2&offset=0")),
      ...(await numbers("/purchase-orders?sort=supplierName&limit=2&offset=2")),
    ];
    expect(windows).toEqual(all);
  });

  it("refuses a key the list does not sort on, and the export takes the sort too", async () => {
    await seedOrders();
    for (const bad of ["total", "-", "supplier name", "--orderNumber"]) {
      expect([bad, (await get(`/purchase-orders?sort=${encodeURIComponent(bad)}`)).statusCode]).toEqual([bad, 400]);
    }
    const csv = await get("/purchase-orders/csv?sort=-supplierName");
    expect(csv.statusCode).toBe(200);
    const lines = csv.body.trim().split("\n").slice(1);
    expect(lines.map((l) => l.match(/IO-\d/)?.[0])).toEqual(["IO-4", "IO-3", "IO-1", "IO-2"]);
  });
});
