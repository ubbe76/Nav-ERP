import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  articleSuppliers,
  auditLog,
  db,
  manufacturingOrders,
  moMaterialConsumptions,
  moOperations,
  permissionGroups,
  purchaseOrderRows,
  salesOrderRows,
  salesOrders,
  suppliers,
} from "@navet/db";
import { createArticleSchema, createWorkCenterSchema } from "@navet/shared";
import { buildApp } from "../src/app.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";
import { createManufacturingRepository } from "../src/modules/manufacturing/repository/manufacturing.repository.js";
import { createManufacturingService } from "../src/modules/manufacturing/service/manufacturing.service.js";
import type { SupplyPreview } from "../src/modules/planning/service/supply.js";
import type { SalesFollowUp } from "../src/modules/planning/service/sales-follow-up.js";
import { testArticleService, testDocumentPdfService } from "./helpers/services.js";
import { parsed } from "./helpers/parsed.js";
import { unwiredSalesOrderLinks } from "./helpers/unwired.js";

// Kundorderns ändringar följer med (KO → TO → inköp etapp 5) against the
// real app, on what Skapa det som saknas made for a kundorder: the
// follow-up of a row (the linked TO, the halvfabrikat under it, the IO rows
// bought for them), Ta bort raden with them in ONE transaction, Behåll till
// lager, a cancelled TO that no longer blocks the row, Antal ner (Minska
// tillverkningsordern), a new date (Planera om strukturen suggested), Avbryt
// order with the handelsvara bought for it, the 409/400 and who may.

const authService = createAuthService(createAuthRepository(db), "unused", createAuditRepository(db));
const mfgService = createManufacturingService(createManufacturingRepository(db), testDocumentPdfService, testArticleService, unwiredSalesOrderLinks);

const TRUNCATE = sql`TRUNCATE audit_log, purchase_receipts, purchase_order_rows, purchase_orders, article_suppliers, suppliers,
  mo_operation_plan_days, mo_material_consumptions, mo_operation_scrap, mo_reports, mo_operations, manufacturing_orders, routing_operations,
  work_centers, production_groups, sales_order_rows, sales_orders, customers, stock_transactions, stock_locations, warehouses,
  bom_components, articles, user_settings, users CASCADE`;
const DELETE_GROUPS = sql`DELETE FROM permission_groups WHERE code LIKE 'FU%'`;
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

async function session(permissions: string[] | null, opts: { role?: "user" | "admin"; readOnly?: boolean } = {}) {
  let permissionGroupId: string | null = null;
  if (permissions) {
    const [g] = await db
      .insert(permissionGroups)
      .values({ code: `FU${crypto.randomUUID().slice(0, 6)}`, name: "T", permissions })
      .returning();
    permissionGroupId = g!.id;
  }
  const email = `fu-${crypto.randomUUID()}@example.com`;
  await authService.createUser({ email, password: PASSWORD, name: "P", role: opts.role ?? "user", permissionGroupId, readOnly: opts.readOnly ?? false });
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PASSWORD } });
  expect(res.statusCode).toBe(200);
  return `session=${res.cookies.find((c) => c.name === "session")!.value}`;
}

function inject(cookie: string, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: unknown) {
  return app.inject({ method, url, headers: { cookie }, ...(payload !== undefined ? { payload: payload as object } : {}) });
}

async function makeArticle(articleNumber: string, type: "purchased" | "manufactured") {
  return testArticleService.createArticle(parsed(createArticleSchema, { articleNumber, name: `Artikel ${articleNumber}`, type, active: true }));
}

// A product P (Op 10 on a machine, Op 20 lego at Lackeriet) made of a
// halvfabrikat H (made of plate PL) and 2 × PL; a handelsvara K. A
// kundorder of 5 × P and 3 × K, and Skapa det som saknas run on it: TO-P
// (linked to the row) and TO-H, a draft at Plåtgrossisten (the plates and
// K), a lego draft at Lackeriet (P's Op 20).
async function world(rows: { p?: number; k?: number } = { p: 5, k: 3 }) {
  const admin = await session(null, { role: "admin" });
  const [plåt] = await db.insert(suppliers).values({ supplierNumber: "L1", name: "Plåtgrossisten AB" }).returning();
  const [lack] = await db.insert(suppliers).values({ supplierNumber: "L2", name: "Lackeriet AB" }).returning();
  const machine = await mfgService.createWorkCenter(parsed(createWorkCenterSchema, { code: "100", name: "Kant", type: "machine", hoursPerDay: 8, active: true }));
  const lego = await mfgService.createWorkCenter(
    parsed(createWorkCenterSchema, { code: "900", name: "Lack", type: "subcontract", supplierId: lack!.id, leadTimeDays: 2, active: true })
  );
  const pl = await makeArticle("PL-1", "purchased");
  const k = await makeArticle("K-1", "purchased");
  const h = await makeArticle("H-1", "manufactured");
  const p = await makeArticle("P-1", "manufactured");
  await db.insert(articleSuppliers).values([
    { articleId: pl.id, supplierId: plåt!.id, price: "10", isPrimary: true, leadTimeDays: 3 },
    { articleId: k.id, supplierId: plåt!.id, price: "50", isPrimary: true, leadTimeDays: 3 },
  ]);
  await testArticleService.addBomComponent(h.id, { componentArticleId: pl.id, quantity: 1 });
  await testArticleService.addBomComponent(p.id, { componentArticleId: h.id, quantity: 1 });
  await testArticleService.addBomComponent(p.id, { componentArticleId: pl.id, quantity: 2 });
  await mfgService.createRoutingOperation(h.id, { sequenceNo: 10, workCenterId: machine.id, setupTime: 0, runTimePerUnit: 30 });
  await mfgService.createRoutingOperation(p.id, { sequenceNo: 10, workCenterId: machine.id, setupTime: 0, runTimePerUnit: 60 });
  await mfgService.createRoutingOperation(p.id, { sequenceNo: 20, workCenterId: lego.id, setupTime: 0, runTimePerUnit: 0, setupPrice: 500, unitPrice: 100 });
  const customer = await inject(admin, "POST", "/api/v1/customers", { name: "Kund AB", active: true });
  const order = await inject(admin, "POST", "/api/v1/quotes", {
    customerId: customer.json().id,
    confirm: true,
    rows: [
      ...(rows.p ? [{ articleId: p.id, quantity: rows.p, unitPrice: 1000 }] : []),
      ...(rows.k ? [{ articleId: k.id, quantity: rows.k, unitPrice: 100 }] : []),
    ],
  });
  expect(order.statusCode).toBe(201);
  const body = order.json() as { order: { id: string; orderNumber: string }; rows: { id: string; articleId: string }[] };
  const shown = (await inject(admin, "GET", `/api/v1/sales-orders/${body.order.id}/supply`)).json() as SupplyPreview;
  const made = await inject(admin, "POST", `/api/v1/sales-orders/${body.order.id}/supply`, { expected: shown.expected });
  expect(made.statusCode).toBe(201);
  const mos = await db.select().from(manufacturingOrders);
  const ko = {
    id: body.order.id,
    orderNumber: body.order.orderNumber,
    pRow: body.rows.find((r) => r.articleId === p.id)?.id ?? null,
    kRow: body.rows.find((r) => r.articleId === k.id)?.id ?? null,
  };
  return {
    admin,
    ko,
    p,
    k,
    pl,
    toP: mos.find((m) => m.articleId === p.id) ?? null,
    toH: mos.find((m) => m.articleId === h.id) ?? null,
  };
}

async function followUp(cookie: string, koId: string, rowId?: string): Promise<SalesFollowUp> {
  const res = await inject(cookie, "GET", `/api/v1/sales-orders/${koId}/follow-up${rowId ? `?rowId=${rowId}` : ""}`);
  expect(res.statusCode).toBe(200);
  return res.json();
}

function apply(cookie: string, koId: string, shown: SalesFollowUp, body: Record<string, unknown>) {
  return inject(cookie, "POST", `/api/v1/sales-orders/${koId}/follow-up`, {
    cancelOrderIds: [],
    removePurchaseRowIds: [],
    expected: shown.expected,
    ...body,
  });
}

const auditOf = (entityType: string, action: string) =>
  db.select().from(auditLog).where(and(eq(auditLog.entityType, entityType), eq(auditLog.action, action)));

describe("the follow-up of a row", () => {
  it("lists the linked TO, the halvfabrikat under it and the IO rows bought for them — never the other row's", async () => {
    const w = await world();
    const shown = await followUp(w.admin, w.ko.id, w.ko.pRow!);
    expect(shown.rowId).toBe(w.ko.pRow);
    expect(shown.rows.map((r) => [r.articleNumber, r.quantityOrdered, r.linkedQuantity])).toEqual([["P-1", 5, 5]]);
    expect(shown.orders.map((o) => [o.orderNumber, o.level, o.parentOrderId, o.exclusive, o.cancellable])).toEqual([
      [w.toP!.orderNumber, 0, null, true, true],
      [w.toH!.orderNumber, 1, w.toP!.id, true, true],
    ]);
    // The plates for P and H and the lego row for P's Op 20 — all Utkast,
    // all bought for the tree, so they can go with it.
    expect(shown.purchaseRows.map((r) => [r.articleNumber, r.lego, r.status, r.removable, r.shared]).sort()).toEqual([
      ["P-1", true, "draft", true, false],
      ["PL-1", false, "draft", true, false],
      ["PL-1", false, "draft", true, false],
    ]);
    for (const r of shown.purchaseRows) {
      expect(r.forRowIds).toEqual([]);
      expect(r.forOrderIds.every((id) => id === w.toP!.id || id === w.toH!.id)).toBe(true);
    }
    expect(shown.reductions).toEqual([]);

    // The handelsvara's row: its own IO row only.
    const kShown = await followUp(w.admin, w.ko.id, w.ko.kRow!);
    expect(kShown.orders).toEqual([]);
    expect(kShown.purchaseRows.map((r) => [r.articleNumber, r.forRowIds, r.removable])).toEqual([["K-1", [w.ko.kRow], true]]);
  });

  it("is empty for an unknown row and 404 for an unknown order", async () => {
    const w = await world();
    const shown = await followUp(w.admin, w.ko.id, crypto.randomUUID());
    expect([shown.rows, shown.orders, shown.purchaseRows]).toEqual([[], [], []]);
    expect((await inject(w.admin, "GET", `/api/v1/sales-orders/${crypto.randomUUID()}/follow-up`)).statusCode).toBe(404);
  });
});

describe("Ta bort raden", () => {
  it("removes the row, cancels the chosen TOs and removes the IO rows in one go, with the event log", async () => {
    const w = await world();
    const shown = await followUp(w.admin, w.ko.id, w.ko.pRow!);
    const res = await apply(w.admin, w.ko.id, shown, {
      action: "remove_row",
      rowId: w.ko.pRow,
      cancelOrderIds: [w.toP!.id, w.toH!.id],
      removePurchaseRowIds: shown.purchaseRows.map((r) => r.rowId),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      action: "remove_row",
      cancelledOrders: [w.toP!.orderNumber, w.toH!.orderNumber],
      keptOrders: [],
    });
    expect(await db.select().from(salesOrderRows).where(eq(salesOrderRows.id, w.ko.pRow!))).toEqual([]);
    const mos = await db.select().from(manufacturingOrders).where(inArray(manufacturingOrders.id, [w.toP!.id, w.toH!.id]));
    expect(mos.map((m) => [m.status, m.salesOrderRowId])).toEqual([
      ["cancelled", null],
      ["cancelled", null],
    ]);
    // Only K's row is left on the plate draft; the lego draft is empty.
    const ioRows = await db.select().from(purchaseOrderRows);
    expect(ioRows.map((r) => r.articleId)).toEqual([w.k.id]);
    expect((await auditOf("manufacturing_order", "cancelled")).map((a) => (a.detail as { forOrder: string }).forOrder)).toEqual([
      w.ko.orderNumber,
      w.ko.orderNumber,
    ]);
    expect(await auditOf("manufacturing_order", "sales_order_unlinked")).toEqual([]);
    expect((await auditOf("purchase_order_row", "row_deleted")).length).toBe(3);
    expect((await auditOf("sales_order_row", "row_deleted")).map((a) => a.entityId)).toEqual([w.ko.orderNumber]);
  });

  it("Behåll till lager: the TO stays, without its link; the halvfabrikat and IO rows are untouched", async () => {
    const w = await world();
    const shown = await followUp(w.admin, w.ko.id, w.ko.pRow!);
    const res = await apply(w.admin, w.ko.id, shown, { action: "remove_row", rowId: w.ko.pRow, bumpRevision: false });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ cancelledOrders: [], keptOrders: [w.toP!.orderNumber], removedPurchaseRows: [] });
    const [p] = await db.select().from(manufacturingOrders).where(eq(manufacturingOrders.id, w.toP!.id));
    expect([p!.status, p!.salesOrderRowId]).toEqual(["released", null]);
    const [h] = await db.select().from(manufacturingOrders).where(eq(manufacturingOrders.id, w.toH!.id));
    expect(h!.status).toBe("released");
    expect((await db.select().from(purchaseOrderRows)).length).toBe(4);
    expect((await auditOf("manufacturing_order", "sales_order_unlinked")).map((a) => [a.entityId, a.detail])).toEqual([
      [w.toP!.orderNumber, { forOrder: w.ko.orderNumber, row: "P-1" }],
    ]);
  });

  it("a cancelled TO no longer blocks the row: the old DELETE refuses, the follow-up lets go of it", async () => {
    const w = await world();
    expect((await inject(w.admin, "POST", `/api/v1/manufacturing-orders/${w.toP!.id}/cancel`)).statusCode).toBe(200);
    const refused = await inject(w.admin, "DELETE", `/api/v1/sales-orders/${w.ko.id}/rows/${w.ko.pRow}`);
    expect([refused.statusCode, refused.json().code]).toEqual([409, "row-has-manufacturing-orders"]);
    const shown = await followUp(w.admin, w.ko.id, w.ko.pRow!);
    // The cancelled TO is listed (it goes off the row), never cancellable;
    // nothing under it is pegged any more.
    expect(shown.orders.map((o) => [o.orderNumber, o.status, o.cancellable, o.cancelBlock])).toEqual([
      [w.toP!.orderNumber, "cancelled", false, "status"],
    ]);
    const res = await apply(w.admin, w.ko.id, shown, { action: "remove_row", rowId: w.ko.pRow });
    expect(res.statusCode).toBe(200);
    const [p] = await db.select().from(manufacturingOrders).where(eq(manufacturingOrders.id, w.toP!.id));
    expect([p!.status, p!.salesOrderRowId]).toEqual(["cancelled", null]);
  });

  it("409 with the fresh follow-up when the picture changed, 400 for a choice that cannot be carried out — nothing written", async () => {
    const w = await world();
    const shown = await followUp(w.admin, w.ko.id, w.ko.pRow!);
    const stale = { ...shown, expected: { ...shown.expected, orderIds: [shown.expected.orderIds[0]!] } };
    const changed = await apply(w.admin, w.ko.id, stale, { action: "remove_row", rowId: w.ko.pRow });
    expect([changed.statusCode, changed.json().code]).toEqual([409, "sales-follow-up-changed"]);
    expect((changed.json().result as SalesFollowUp).expected).toEqual(shown.expected);
    // The halvfabrikat without its parent.
    const half = await apply(w.admin, w.ko.id, shown, { action: "remove_row", rowId: w.ko.pRow, cancelOrderIds: [w.toH!.id] });
    expect([half.statusCode, half.json().code]).toEqual([400, "sales-follow-up-choice-invalid"]);
    // An IO row still needed: the TO it is bought for stays.
    const needed = await apply(w.admin, w.ko.id, shown, {
      action: "remove_row",
      rowId: w.ko.pRow,
      removePurchaseRowIds: [shown.purchaseRows.find((r) => r.lego)!.rowId],
    });
    expect([needed.statusCode, needed.json().code]).toEqual([400, "sales-follow-up-choice-invalid"]);
    expect((await db.select().from(salesOrderRows).where(eq(salesOrderRows.id, w.ko.pRow!))).length).toBe(1);
    expect((await db.select().from(manufacturingOrders).where(eq(manufacturingOrders.status, "cancelled"))).length).toBe(0);
    expect((await db.select().from(purchaseOrderRows)).length).toBe(4);
  });
});

describe("Antal ner — Minska tillverkningsordern", () => {
  it("suggests the smaller quantity; the TO and its material follow, the lego order is a warning", async () => {
    const w = await world();
    const patched = await inject(w.admin, "PATCH", `/api/v1/sales-orders/${w.ko.id}/rows/${w.ko.pRow}`, { quantity: 3, bumpRevision: false });
    expect(patched.statusCode).toBe(200);
    const shown = await followUp(w.admin, w.ko.id, w.ko.pRow!);
    expect(shown.reductions.map((r) => [r.orderNumber, r.action, r.quantity, r.suggestedQuantity])).toEqual([[w.toP!.orderNumber, "reduce", 5, 3]]);

    const res = await inject(w.admin, "POST", `/api/v1/manufacturing-orders/${w.toP!.id}/reduce-quantity`, { quantity: 3, expectedQuantity: 5 });
    expect(res.statusCode).toBe(200);
    expect(Number(res.json().order.quantity)).toBe(3);
    const warnings = res.json().warnings as string[];
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/^Operation 20 är beställd för 5 st \(.+\) — ändra antalet hos leverantören\.$/);
    const material = await db.select().from(moMaterialConsumptions).where(eq(moMaterialConsumptions.manufacturingOrderId, w.toP!.id));
    expect(material.map((m) => Number(m.quantityPlanned)).sort((a, b) => a - b)).toEqual([3, 6]);
    expect((await auditOf("manufacturing_order", "quantity_reduced")).map((a) => a.detail)).toEqual([
      { before: { quantity: "5.0000" }, after: { quantity: "3.0000" }, warnings },
    ]);
    // Nothing more to suggest.
    expect((await followUp(w.admin, w.ko.id, w.ko.pRow!)).reductions).toEqual([]);
  });

  it("409: a changed quantity, a quantity not below the order's, below what is reported", async () => {
    const w = await world();
    const url = `/api/v1/manufacturing-orders/${w.toP!.id}/reduce-quantity`;
    const changed = await inject(w.admin, "POST", url, { quantity: 3, expectedQuantity: 4 });
    expect([changed.statusCode, changed.json().code, changed.json().currentQuantity]).toEqual([409, "mo-quantity-changed", "5.0000"]);
    const same = await inject(w.admin, "POST", url, { quantity: 5, expectedQuantity: 5 });
    expect([same.statusCode, same.json().code]).toEqual([409, "mo-quantity-not-reduced"]);
    await db.update(moOperations).set({ quantityCompleted: "2" }).where(eq(moOperations.manufacturingOrderId, w.toP!.id));
    const below = await inject(w.admin, "POST", url, { quantity: 1, expectedQuantity: 5 });
    expect([below.statusCode, below.json().code, below.json().minimum]).toEqual([409, "mo-quantity-below-reported", 2]);
    const [p] = await db.select().from(manufacturingOrders).where(eq(manufacturingOrders.id, w.toP!.id));
    expect(p!.quantity).toBe("5.0000");
    expect((await inject(w.admin, "POST", url, { quantity: 2, expectedQuantity: 5 })).statusCode).toBe(200);
  });
});

describe("Nytt leveransdatum", () => {
  it("suggests Planera om strukturen for the linked TO against the row's new ship date", async () => {
    const w = await world();
    const patched = await inject(w.admin, "PATCH", `/api/v1/sales-orders/${w.ko.id}/rows/${w.ko.pRow}`, {
      expectedDeliveryDate: "2027-03-17",
      bumpRevision: false,
    });
    expect(patched.statusCode).toBe(200);
    const shown = await followUp(w.admin, w.ko.id);
    const replan = shown.replans.find((r) => r.manufacturingOrderId === w.toP!.id)!;
    expect(replan.dueDate).toBe(w.toP!.dueDate);
    expect(replan.shipDate <= "2027-03-17" && replan.shipDate >= "2027-03-10").toBe(true);
    expect(shown.rows.find((r) => r.rowId === w.ko.pRow)!.shipDate).toBe(replan.shipDate);
  });
});

describe("Avbryt order", () => {
  it("cancels a Bekräftad order and removes the handelsvara's Utkast row bought for it", async () => {
    const w = await world({ k: 3 });
    const shown = await followUp(w.admin, w.ko.id);
    expect(shown.purchaseRows.map((r) => [r.articleNumber, r.forRowIds, r.removable])).toEqual([["K-1", [w.ko.kRow], true]]);
    const res = await apply(w.admin, w.ko.id, shown, { action: "cancel_order", removePurchaseRowIds: [shown.purchaseRows[0]!.rowId] });
    expect(res.statusCode).toBe(200);
    expect(res.json().removedPurchaseRows).toEqual([{ orderNumber: shown.purchaseRows[0]!.orderNumber, articleNumber: "K-1" }]);
    const [ko] = await db.select().from(salesOrders).where(eq(salesOrders.id, w.ko.id));
    expect(ko!.status).toBe("cancelled");
    expect(await db.select().from(purchaseOrderRows)).toEqual([]);
    expect((await auditOf("sales_order", "cancelled")).map((a) => a.entityId)).toEqual([w.ko.orderNumber]);
  });

  it("an order in production is not cancelled — 409, nothing written", async () => {
    const w = await world();
    const shown = await followUp(w.admin, w.ko.id);
    const res = await apply(w.admin, w.ko.id, shown, { action: "cancel_order" });
    expect([res.statusCode, res.json().code]).toEqual([409, "invalid-status-transition"]);
    const [p] = await db.select().from(manufacturingOrders).where(eq(manufacturingOrders.id, w.toP!.id));
    expect(p!.salesOrderRowId).toBe(w.ko.pRow);
  });
});

describe("who may", () => {
  it("the seller removes the row and keeps the TO; cancelling a TO needs Tillverkning, an IO row Inköp or Tillverkning", async () => {
    const w = await world();
    const seller = await session(["forsaljning"]);
    const shown = await followUp(seller, w.ko.id, w.ko.pRow!);
    const cancel = await apply(seller, w.ko.id, shown, { action: "remove_row", rowId: w.ko.pRow, cancelOrderIds: [w.toP!.id] });
    expect(cancel.statusCode).toBe(403);
    const remove = await apply(seller, w.ko.id, shown, {
      action: "remove_row",
      rowId: w.ko.pRow,
      cancelOrderIds: [],
      removePurchaseRowIds: [shown.purchaseRows[0]!.rowId],
    });
    expect(remove.statusCode).toBe(403);
    expect((await apply(seller, w.ko.id, shown, { action: "remove_row", rowId: w.ko.pRow })).statusCode).toBe(200);
  });

  it("Inköp reads the follow-up but never removes the row; a read-only account is refused; Minska antal is Tillverkning's", async () => {
    const w = await world();
    const buyer = await session(["inkop"]);
    const shown = await followUp(buyer, w.ko.id, w.ko.pRow!);
    expect((await apply(buyer, w.ko.id, shown, { action: "remove_row", rowId: w.ko.pRow })).statusCode).toBe(403);
    const reader = await session(["forsaljning", "tillverkning", "inkop"], { readOnly: true });
    const ro = await apply(reader, w.ko.id, shown, { action: "remove_row", rowId: w.ko.pRow });
    expect([ro.statusCode, ro.json().code]).toEqual([403, "read-only-account"]);
    const seller = await session(["forsaljning"]);
    expect((await inject(seller, "POST", `/api/v1/manufacturing-orders/${w.toP!.id}/reduce-quantity`, { quantity: 3, expectedQuantity: 5 })).statusCode).toBe(403);
    const planner = await session(["tillverkning"]);
    expect((await inject(planner, "POST", `/api/v1/manufacturing-orders/${w.toP!.id}/reduce-quantity`, { quantity: 3, expectedQuantity: 5 })).statusCode).toBe(200);
  });

  it("zod: an unknown action, a duplicate id, a bad quantity", async () => {
    const w = await world();
    const base = { cancelOrderIds: [], removePurchaseRowIds: [], expected: { orderIds: [], purchaseRowIds: [] } };
    expect((await inject(w.admin, "POST", `/api/v1/sales-orders/${w.ko.id}/follow-up`, { ...base, action: "nope" })).statusCode).toBe(400);
    const dup = crypto.randomUUID();
    expect(
      (await inject(w.admin, "POST", `/api/v1/sales-orders/${w.ko.id}/follow-up`, { ...base, action: "cancel_order", cancelOrderIds: [dup, dup] })).statusCode
    ).toBe(400);
    expect((await inject(w.admin, "POST", `/api/v1/manufacturing-orders/${w.toP!.id}/reduce-quantity`, { quantity: 0, expectedQuantity: 5 })).statusCode).toBe(400);
    expect((await inject(w.admin, "POST", `/api/v1/manufacturing-orders/${w.toP!.id}/reduce-quantity`, { quantity: "", expectedQuantity: 5 })).statusCode).toBe(400);
  });
});
