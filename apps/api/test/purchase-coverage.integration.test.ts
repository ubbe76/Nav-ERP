import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { articleSuppliers, db, manufacturingOrders, permissionGroups, purchaseOrderRows, purchaseOrders, suppliers } from "@navet/db";
import { createArticleSchema, createWorkCenterSchema, type AlertsResponse } from "@navet/shared";
import { buildApp } from "../src/app.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";
import { createManufacturingRepository } from "../src/modules/manufacturing/repository/manufacturing.repository.js";
import { createManufacturingService } from "../src/modules/manufacturing/service/manufacturing.service.js";
import type { SupplyPreview } from "../src/modules/planning/service/supply.js";
import type { CreateSupplyResult, PurchaseOrderCoverage } from "../src/modules/planning/service/planning.service.js";
import { addDays } from "../src/modules/system/service/delivery-days.js";
import { testArticleService, testDocumentPdfService } from "./helpers/services.js";
import { parsed } from "./helpers/parsed.js";
import { unwiredSalesOrderLinks } from "./helpers/unwired.js";

// Till på inköpsordern (KO → TO → inköp, etapp 3) against the real app: a
// kundorder supplied with Skapa det som saknas (etapp 1) — then what each
// row of the IOs it made covers (GET /purchase-orders/:id/coverage): the
// plate for each TO walked up to the kundorder, the handelsvara for the
// kundorder directly, the lego row its own operation; late once the
// supplier confirms a date after the need, and the IO list's filter
// Kommer för sent för behovet (status=need_late).

const authService = createAuthService(createAuthRepository(db), "unused", createAuditRepository(db));
const mfgService = createManufacturingService(createManufacturingRepository(db), testDocumentPdfService, testArticleService, unwiredSalesOrderLinks);

const TRUNCATE = sql`TRUNCATE audit_log, purchase_receipts, purchase_order_rows, purchase_orders, article_suppliers, suppliers,
  mo_operation_plan_days, mo_material_consumptions, mo_operation_scrap, mo_operations, manufacturing_orders, routing_operations,
  work_centers, production_groups, sales_order_rows, sales_orders, customers, stock_transactions, stock_locations, warehouses,
  bom_components, articles, user_settings, users CASCADE`;
const DELETE_GROUPS = sql`DELETE FROM permission_groups WHERE code LIKE 'PC%'`;
const PASSWORD = "correcthorsebattery";

let app: ReturnType<typeof buildApp>;

beforeAll(async () => {
  app = buildApp();
  await app.ready();
});
beforeEach(async () => {
  await db.execute(TRUNCATE);
  await db.execute(DELETE_GROUPS);
});
afterAll(async () => {
  await app.close();
  await db.execute(TRUNCATE);
  await db.execute(DELETE_GROUPS);
});

async function session(permissions: string[] | null, opts: { role?: "user" | "admin" } = {}) {
  let permissionGroupId: string | null = null;
  if (permissions) {
    const [g] = await db
      .insert(permissionGroups)
      .values({ code: `PC${crypto.randomUUID().slice(0, 6)}`, name: "T", permissions })
      .returning();
    permissionGroupId = g!.id;
  }
  const email = `pc-${crypto.randomUUID()}@example.com`;
  const user = await authService.createUser({ email, password: PASSWORD, name: "P", role: opts.role ?? "user", permissionGroupId, readOnly: false });
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PASSWORD } });
  expect(res.statusCode).toBe(200);
  return { user, cookie: `session=${res.cookies.find((c) => c.name === "session")!.value}` };
}

function inject(cookie: string, method: "GET" | "POST", url: string, payload?: unknown) {
  return app.inject({ method, url, headers: { cookie }, ...(payload !== undefined ? { payload: payload as object } : {}) });
}

async function makeSupplier(name: string) {
  const [row] = await db.insert(suppliers).values({ supplierNumber: `L${crypto.randomUUID().slice(0, 8)}`, name }).returning();
  return row!;
}

async function makeArticle(articleNumber: string, type: "purchased" | "manufactured") {
  return testArticleService.createArticle(parsed(createArticleSchema, { articleNumber, name: `Artikel ${articleNumber}`, type, active: true }));
}

// A product P (Op 10 on a machine, Op 20 lego at Lackeriet) made of a
// semi-finished part H (made of plate) and plate PL; a handelsvara K. A
// kundorder for 5 × P and 3 × K, supplied with Skapa det som saknas: TOs
// for P and H, one draft at Plåtgrossisten (H's plate 5, P's plate 10, K 3)
// and one at Lackeriet (P's Op 20).
async function world() {
  const admin = await session(null, { role: "admin" });
  const plåt = await makeSupplier("Plåtgrossisten AB");
  const lack = await makeSupplier("Lackeriet AB");
  const machine = await mfgService.createWorkCenter(parsed(createWorkCenterSchema, { code: "100", name: "Kant", type: "machine", hoursPerDay: 8, active: true }));
  const lego = await mfgService.createWorkCenter(
    parsed(createWorkCenterSchema, { code: "900", name: "Lack", type: "subcontract", supplierId: lack.id, leadTimeDays: 2, active: true })
  );
  const pl = await makeArticle("PL-1", "purchased");
  const k = await makeArticle("K-1", "purchased");
  const h = await makeArticle("H-1", "manufactured");
  const p = await makeArticle("P-1", "manufactured");
  await db.insert(articleSuppliers).values([
    { articleId: pl.id, supplierId: plåt.id, price: "10", isPrimary: true, leadTimeDays: 3 },
    { articleId: k.id, supplierId: plåt.id, price: "50", isPrimary: true, leadTimeDays: 3 },
  ]);
  await testArticleService.addBomComponent(h.id, { componentArticleId: pl.id, quantity: 1 });
  await testArticleService.addBomComponent(p.id, { componentArticleId: h.id, quantity: 1 });
  await testArticleService.addBomComponent(p.id, { componentArticleId: pl.id, quantity: 2 });
  await mfgService.createRoutingOperation(h.id, { sequenceNo: 10, workCenterId: machine.id, setupTime: 0, runTimePerUnit: 30 });
  await mfgService.createRoutingOperation(p.id, { sequenceNo: 10, workCenterId: machine.id, setupTime: 0, runTimePerUnit: 60 });
  await mfgService.createRoutingOperation(p.id, { sequenceNo: 20, workCenterId: lego.id, setupTime: 0, runTimePerUnit: 0, unitPrice: 100 });
  const customer = await inject(admin.cookie, "POST", "/api/v1/customers", { name: "Kund AB", active: true });
  const order = await inject(admin.cookie, "POST", "/api/v1/quotes", {
    customerId: customer.json().id,
    confirm: true,
    rows: [
      { articleId: p.id, quantity: 5, unitPrice: 1000 },
      { articleId: k.id, quantity: 3, unitPrice: 100 },
    ],
  });
  expect(order.statusCode).toBe(201);
  const ko = order.json() as { order: { id: string; orderNumber: string }; rows: { id: string; articleId: string }[] };
  const shown = (await inject(admin.cookie, "GET", `/api/v1/sales-orders/${ko.order.id}/supply`)).json() as SupplyPreview;
  const made = await inject(admin.cookie, "POST", `/api/v1/sales-orders/${ko.order.id}/supply`, { expected: shown.expected, setDeliveryDate: true });
  expect(made.statusCode).toBe(201);
  const result = made.json() as CreateSupplyResult;
  const plateIo = result.purchaseOrders.find((o) => o.kind === "purchase")!;
  const legoIo = result.purchaseOrders.find((o) => o.kind === "subcontract")!;
  const mos = await db.select().from(manufacturingOrders);
  return {
    admin,
    pl,
    k,
    h,
    p,
    ko: ko.order,
    koRows: ko.rows,
    deliveryDate: result.deliveryDate!,
    plateIo,
    legoIo,
    toH: mos.find((m) => m.articleId === h.id)!,
    toP: mos.find((m) => m.articleId === p.id)!,
  };
}

async function coverage(cookie: string, ioId: string): Promise<PurchaseOrderCoverage> {
  const res = await inject(cookie, "GET", `/api/v1/purchase-orders/${ioId}/coverage`);
  expect(res.statusCode).toBe(200);
  return res.json();
}

async function rowsOf(ioId: string) {
  return db.select().from(purchaseOrderRows).where(eq(purchaseOrderRows.purchaseOrderId, ioId));
}

describe("Till på inköpsordern — GET /purchase-orders/:id/coverage", () => {
  it("each plate row covers its TO, walked up to the kundorder; the handelsvara covers the kundorder; nothing is late", async () => {
    const w = await world();
    const cov = await coverage(w.admin.cookie, w.plateIo.id);
    expect([cov.orderNumber, cov.status]).toEqual([w.plateIo.orderNumber, "draft"]);
    const rows = await rowsOf(w.plateIo.id);
    const byRow = (articleId: string, quantity: number) => {
      const row = rows.find((r) => r.articleId === articleId && Number(r.quantityOrdered) === quantity)!;
      return cov.rows.find((c) => c.rowId === row.id)!;
    };
    const koEnd = {
      kind: "sales_order",
      salesOrderId: w.ko.id,
      orderNumber: w.ko.orderNumber,
      customer: "Kund AB",
      salesOrderRowId: w.koRows[0]!.id,
      promisedDate: w.deliveryDate,
    };

    // The two plate rows cover H's 5 and P's 10 between them — which row
    // takes which is the pegging's FIFO (rows on the same day go in id
    // order), the same derived koppling as the TO card's Täcks av.
    const plate = [byRow(w.pl.id, 5), byRow(w.pl.id, 10)];
    const covered = new Map<string, number>();
    for (const t of plate.flatMap((r) => r.targets)) {
      expect([t.kind, t.late]).toEqual(["manufacturing_order", false]);
      expect(t.ends).toEqual([koEnd]);
      covered.set(t.documentId!, (covered.get(t.documentId!) ?? 0) + t.quantity);
    }
    expect(Object.fromEntries(covered)).toEqual({ [w.toH.id]: 5, [w.toP.id]: 10 });
    expect(plate.flatMap((r) => r.targets).find((t) => t.documentId === w.toH.id)!.partner).toBe("H-1 — Artikel H-1");
    expect(plate.every((r) => r.surplus === 0)).toBe(true);

    // The handelsvara: the kundorder row itself, with what was promised.
    const k = byRow(w.k.id, 3);
    expect(k.targets.map((t) => [t.kind, t.documentId, t.documentNumber, t.partner, t.promisedDate, t.salesOrderRowId])).toEqual([
      ["sales_order", w.ko.id, w.ko.orderNumber, "Kund AB", w.deliveryDate, w.koRows[1]!.id],
    ]);
    expect(k.targets[0]!.ends).toEqual([]);
    expect(cov.rows.every((r) => !r.late)).toBe(true);
  });

  it("the lego row covers its own operation, needed back by the operation's finish — walked up to the kundorder", async () => {
    const w = await world();
    const cov = await coverage(w.admin.cookie, w.legoIo.id);
    expect(cov.rows).toHaveLength(1);
    const [row] = cov.rows;
    expect(row!.targets.map((t) => [t.kind, t.documentId, t.operationSequenceNo, t.quantity, t.late])).toEqual([
      ["manufacturing_order", w.toP.id, 20, 5, false],
    ]);
    expect(row!.targets[0]!.needDate).not.toBeNull();
    expect(row!.targets[0]!.ends.map((e) => e.orderNumber)).toEqual([w.ko.orderNumber]);
  });

  it("a confirmed date after the need makes the rows late — and the IO list's filter Kommer för sent för behovet finds the order", async () => {
    const w = await world();
    const filtered = async () => {
      const res = await inject(w.admin.cookie, "GET", "/api/v1/purchase-orders?status=need_late");
      expect(res.statusCode).toBe(200);
      const body = res.json() as { rows: { id: string }[]; total: number };
      return { ids: body.rows.map((r) => r.id), total: body.total };
    };
    expect(await filtered()).toEqual({ ids: [], total: 0 });

    const late = addDays(w.deliveryDate, 30);
    await db.update(purchaseOrders).set({ confirmedDeliveryDate: late }).where(eq(purchaseOrders.id, w.plateIo.id));
    const cov = await coverage(w.admin.cookie, w.plateIo.id);
    expect(cov.rows).toHaveLength(3);
    for (const row of cov.rows) {
      expect(row.arrivalDate).toBe(late);
      expect(row.late).toBe(true);
      expect(row.daysLate).toBeGreaterThan(0);
      expect(row.targets.every((t) => t.late && t.daysLate > 0)).toBe(true);
    }
    expect(await filtered()).toEqual({ ids: [w.plateIo.id], total: 1 });
    // The alert Inköp som kommer för sent för behovet: the same order (KO → TO → inköp etapp 4).
    const alerts = await inject(w.admin.cookie, "GET", "/api/v1/alerts?kinds=purchase_order_need_late");
    expect(alerts.statusCode).toBe(200);
    const [group] = (alerts.json() as AlertsResponse).groups;
    expect([group!.kind, group!.area, group!.listHref, group!.count]).toEqual(["purchase_order_need_late", "inkop", "/inkop/ordrar?status=need_late", 1]);
    expect(group!.items[0]).toMatchObject({
      key: w.plateIo.id,
      href: `/inkop/ordrar/${w.plateIo.id}`,
      primary: `${w.plateIo.orderNumber} Plåtgrossisten AB`,
      secondary: expect.stringMatching(/^3 rader · upp till \d+ arbetsdagar för sent · behövs från \d{4}-\d{2}-\d{2}$/),
    });
    // With another status in the same filter, both apply.
    const draftOnly = await inject(w.admin.cookie, "GET", "/api/v1/purchase-orders?status=need_late,confirmed");
    expect(draftOnly.json().total).toBe(0);
  });

  it("a cancelled order covers nothing; an unknown one is 404; an Inköp user reads it", async () => {
    const w = await world();
    expect((await inject(w.admin.cookie, "POST", `/api/v1/purchase-orders/${w.legoIo.id}/cancel`)).statusCode).toBe(200);
    expect((await coverage(w.admin.cookie, w.legoIo.id)).rows).toEqual([]);
    const unknown = await inject(w.admin.cookie, "GET", `/api/v1/purchase-orders/${crypto.randomUUID()}/coverage`);
    expect([unknown.statusCode, unknown.json().code]).toEqual([404, "purchase-order-not-found"]);
    const buyer = await session(["inkop"]);
    expect((await coverage(buyer.cookie, w.plateIo.id)).rows).toHaveLength(3);
    const filter = await inject(buyer.cookie, "GET", "/api/v1/purchase-orders?status=need_late");
    expect(filter.statusCode).toBe(200);
  });
});
