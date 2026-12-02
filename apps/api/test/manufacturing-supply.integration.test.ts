import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { articleSuppliers, auditLog, db, manufacturingOrders, moOperations, permissionGroups, purchaseOrderRows, purchaseOrders, suppliers } from "@navet/db";
import { createArticleSchema, createWorkCenterSchema, type CreateManufacturingSupplyInput } from "@navet/shared";
import { buildApp } from "../src/app.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";
import { createManufacturingRepository } from "../src/modules/manufacturing/repository/manufacturing.repository.js";
import { createManufacturingService } from "../src/modules/manufacturing/service/manufacturing.service.js";
import type { ManufacturingSupplyPreview } from "../src/modules/planning/service/supply.js";
import type { CreateManufacturingSupplyResult } from "../src/modules/planning/service/planning.service.js";
import { testArticleService, testDocumentPdfService } from "./helpers/services.js";
import { parsed } from "./helpers/parsed.js";
import { unwiredSalesOrderLinks } from "./helpers/unwired.js";

// Skapa det som saknas on the TO card (KO → TO → inköp, etapp 2) against the
// real app: the preview (GET /manufacturing-orders/:id/supply) and the ONE
// transaction (POST) — the semi-finished TO, the bought material of the TO
// and of the new TO per supplier, the lego operations of both (the TO's own
// not yet bought, the new TO's from its snapshot), the supplier's oldest
// open draft, the 409 with the fresh preview, the refill of a lagerstyrd
// article, and who may do what.

const authService = createAuthService(createAuthRepository(db), "unused", createAuditRepository(db));
const mfgService = createManufacturingService(createManufacturingRepository(db), testDocumentPdfService, testArticleService, unwiredSalesOrderLinks);

const TRUNCATE = sql`TRUNCATE audit_log, purchase_receipts, purchase_order_rows, purchase_orders, article_suppliers, suppliers,
  mo_operation_plan_days, mo_material_consumptions, mo_operation_scrap, mo_operations, manufacturing_orders, routing_operations,
  work_centers, production_groups, sales_order_rows, sales_orders, customers, stock_transactions, stock_locations, warehouses,
  bom_components, articles, user_settings, users CASCADE`;
const DELETE_GROUPS = sql`DELETE FROM permission_groups WHERE code LIKE 'MS%'`;
const PASSWORD = "correcthorsebattery";
const DUE = "2030-03-29";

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
      .values({ code: `MS${crypto.randomUUID().slice(0, 6)}`, name: "T", permissions })
      .returning();
    permissionGroupId = g!.id;
  }
  const email = `ms-${crypto.randomUUID()}@example.com`;
  const user = await authService.createUser({
    email,
    password: PASSWORD,
    name: "P",
    role: opts.role ?? "user",
    permissionGroupId,
    readOnly: opts.readOnly ?? false,
  });
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PASSWORD } });
  expect(res.statusCode).toBe(200);
  return { user, cookie: `session=${res.cookies.find((c) => c.name === "session")!.value}` };
}

async function makeSupplier(name: string) {
  const [row] = await db.insert(suppliers).values({ supplierNumber: `L${crypto.randomUUID().slice(0, 8)}`, name }).returning();
  return row!;
}

async function makeArticle(articleNumber: string, type: "purchased" | "manufactured", extra: Record<string, unknown> = {}) {
  return testArticleService.createArticle(parsed(createArticleSchema, { articleNumber, name: `Artikel ${articleNumber}`, type, active: true, ...extra }));
}

// A product P (Op 10 on a machine, Op 20 lego at Lackeriet) made of a
// semi-finished part H (Op 10 on the machine, Op 20 lego at Lackeriet; made
// of plate), plate PL (bought) and a lagerstyrd screw LS. Plåtgrossisten is
// PL's and LS's primary supplier. An open TO for 5 × P, nothing in stock.
async function world() {
  const admin = await session(null, { role: "admin" });
  const plåt = await makeSupplier("Plåtgrossisten AB");
  const lack = await makeSupplier("Lackeriet AB");
  const machine = await mfgService.createWorkCenter(parsed(createWorkCenterSchema, { code: "100", name: "Kant", type: "machine", hoursPerDay: 8, active: true }));
  const lego = await mfgService.createWorkCenter(
    parsed(createWorkCenterSchema, { code: "900", name: "Lack", type: "subcontract", supplierId: lack.id, leadTimeDays: 2, active: true })
  );
  const pl = await makeArticle("PL-1", "purchased");
  const ls = await makeArticle("LS-1", "purchased", { stockControlled: true, safetyStock: 10 });
  const h = await makeArticle("H-1", "manufactured");
  const p = await makeArticle("P-1", "manufactured");
  await db.insert(articleSuppliers).values([
    { articleId: pl.id, supplierId: plåt.id, price: "10", isPrimary: true, leadTimeDays: 3 },
    { articleId: ls.id, supplierId: plåt.id, price: "1", isPrimary: true, leadTimeDays: 3 },
  ]);
  await testArticleService.addBomComponent(h.id, { componentArticleId: pl.id, quantity: 1 });
  await testArticleService.addBomComponent(p.id, { componentArticleId: h.id, quantity: 1 });
  await testArticleService.addBomComponent(p.id, { componentArticleId: pl.id, quantity: 2 });
  await testArticleService.addBomComponent(p.id, { componentArticleId: ls.id, quantity: 4 });
  await mfgService.createRoutingOperation(h.id, { sequenceNo: 10, workCenterId: machine.id, setupTime: 0, runTimePerUnit: 30 });
  await mfgService.createRoutingOperation(h.id, { sequenceNo: 20, workCenterId: lego.id, setupTime: 0, runTimePerUnit: 0, setupPrice: 500, unitPrice: 100 });
  await mfgService.createRoutingOperation(p.id, { sequenceNo: 10, workCenterId: machine.id, setupTime: 0, runTimePerUnit: 60 });
  await mfgService.createRoutingOperation(p.id, { sequenceNo: 20, workCenterId: lego.id, setupTime: 0, runTimePerUnit: 0, unitPrice: 80 });
  const to = await mfgService.createManufacturingOrder({ articleId: p.id, quantity: 5, dueDate: DUE }, admin.user.id);
  return { admin, plåt, lack, pl, ls, h, p, to };
}

function inject(cookie: string, method: "GET" | "POST", url: string, payload?: unknown) {
  return app.inject({ method, url, headers: { cookie }, ...(payload !== undefined ? { payload: payload as object } : {}) });
}

async function preview(cookie: string, toId: string, query = ""): Promise<ManufacturingSupplyPreview> {
  const res = await inject(cookie, "GET", `/api/v1/manufacturing-orders/${toId}/supply${query}`);
  expect(res.statusCode).toBe(200);
  return res.json();
}

function create(cookie: string, toId: string, shown: ManufacturingSupplyPreview, extra: Partial<CreateManufacturingSupplyInput> = {}) {
  return inject(cookie, "POST", `/api/v1/manufacturing-orders/${toId}/supply`, { expected: shown.expected, ...extra });
}

describe("Skapa det som saknas på TO-kortet — the preview", () => {
  it("the semi-finished TO, the plate for both TOs, the lego operations of both and the lagerstyrd screw", async () => {
    const w = await world();
    const shown = await preview(w.admin.cookie, w.to.id);
    expect(shown.orderNumber).toBe(w.to.orderNumber);
    expect(shown.manufacture.map((m) => [m.articleNumber, m.level, m.quantity])).toEqual([["H-1", 1, 5]]);
    const [purchase, lego] = shown.groups;
    expect([purchase!.kind, purchase!.supplierName, purchase!.target]).toEqual(["purchase", "Plåtgrossisten AB", null]);
    // P's own plate (level 1) and H's (on the new TO's start).
    expect(purchase!.lines.map((l) => [l.articleNumber, l.quantity, l.batchKey === null ? "TO" : "H"]).sort()).toEqual([
      ["PL-1", 10, "TO"],
      ["PL-1", 5, "H"],
    ]);
    for (const line of purchase!.lines) {
      expect(line.needDate).not.toBeNull();
      expect(line.deliveryDate).not.toBeNull();
    }
    // Lego: P's own Op 20 (nothing bought yet) and the new H's Op 20.
    expect([lego!.kind, lego!.supplierName]).toEqual(["subcontract", "Lackeriet AB"]);
    expect(lego!.lines.map((l) => [l.articleNumber, l.sequenceNo, l.quantity, l.batchKey === null ? "TO" : "H"]).sort()).toEqual([
      ["H-1", 20, 5, "H"],
      ["P-1", 20, 5, "TO"],
    ]);
    expect(lego!.lines.every((l) => l.deliveryDate !== null)).toBe(true);
    expect(shown.stock.map((s) => [s.articleNumber, s.type, s.shortQuantity, s.refills])).toEqual([["LS-1", "purchased", 20, null]]);
    expect(shown.counts).toEqual({ manufacturingOrders: 1, purchaseOrders: 2, lines: 4 });
    expect(shown.expected.deliveryDate).toBeNull();
    // With refills: the behovsberäkning's own proposal for the screw.
    const withRefills = await preview(w.admin.cookie, w.to.id, "?withRefills=true");
    expect(withRefills.stock[0]!.refills!.length).toBeGreaterThan(0);
  });

  it("an unknown TO is 404; a closed TO has nothing and cannot be supplied", async () => {
    const w = await world();
    const unknown = await inject(w.admin.cookie, "GET", `/api/v1/manufacturing-orders/${crypto.randomUUID()}/supply`);
    expect([unknown.statusCode, unknown.json().code]).toEqual([404, "manufacturing-order-not-found"]);
    const shown = await preview(w.admin.cookie, w.to.id);
    await db.update(manufacturingOrders).set({ status: "cancelled" }).where(eq(manufacturingOrders.id, w.to.id));
    const closed = await preview(w.admin.cookie, w.to.id);
    expect([closed.manufacture.length, closed.groups.length, closed.stock.length]).toEqual([0, 0, 0]);
    const res = await create(w.admin.cookie, w.to.id, shown);
    expect([res.statusCode, res.json().code]).toEqual([409, "invalid-status-transition"]);
  });
});

describe("Skapa det som saknas på TO-kortet — the one transaction", () => {
  it("makes the semi-finished TO, buys the plate and both lego operations on new drafts and logs it on the TO", async () => {
    const w = await world();
    const shown = await preview(w.admin.cookie, w.to.id);
    const res = await create(w.admin.cookie, w.to.id, shown);
    expect(res.statusCode).toBe(201);
    const result = res.json() as CreateManufacturingSupplyResult;
    expect(result.manufacturingOrders.map((m) => [m.articleNumber, m.level, m.quantity])).toEqual([["H-1", 1, 5]]);
    expect(result.refill).toBeNull();
    const [hMo] = await db.select().from(manufacturingOrders).where(eq(manufacturingOrders.articleId, w.h.id));
    expect([hMo!.status, hMo!.note]).toEqual(["released", `Skapad för ${w.to.orderNumber} (halvfabrikat)`]);

    expect(result.purchaseOrders.map((o) => [o.supplierName, o.kind, o.created, o.rowCount])).toEqual([
      ["Plåtgrossisten AB", "purchase", true, 2],
      ["Lackeriet AB", "subcontract", true, 2],
    ]);
    const ios = await db.select().from(purchaseOrders);
    expect(ios.every((o) => o.status === "draft")).toBe(true);
    const rows = await db.select().from(purchaseOrderRows);
    expect(
      rows
        .filter((r) => r.moOperationId === null)
        .map((r) => [r.articleId, Number(r.quantityOrdered), Number(r.unitPrice)])
        .sort()
    ).toEqual(
      [
        [w.pl.id, 10, 10],
        [w.pl.id, 5, 10],
      ].sort()
    );
    // The lego rows on the TO's own Op 20 and the new H's Op 20, at the
    // snapshot's prices.
    const ops = await db.select().from(moOperations).where(eq(moOperations.sequenceNo, 20));
    const pOp = ops.find((o) => o.manufacturingOrderId === w.to.id)!;
    const hOp = ops.find((o) => o.manufacturingOrderId === hMo!.id)!;
    const legoRows = rows.filter((r) => r.moOperationId !== null);
    expect(
      legoRows
        .map((r) => [r.moOperationId, Number(r.quantityOrdered), Number(r.unitPrice), r.setupPrice === null ? null : Number(r.setupPrice)])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
    ).toEqual(
      [
        [pOp.id, 5, 80, null],
        [hOp.id, 5, 100, 500],
      ].sort((a, b) => String(a[0]).localeCompare(String(b[0])))
    );

    // The händelselogg: the TO's entry names what was made and bought.
    const [entry] = await db.select().from(auditLog).where(eq(auditLog.action, "supply_created"));
    expect([entry!.entityType, entry!.entityId]).toEqual(["manufacturing_order", w.to.orderNumber]);
    expect((entry!.detail as { manufacturingOrders: string }).manufacturingOrders).toBe(hMo!.orderNumber);

    // Done: nothing left for the TO (the screw is lagerstyrt), and the
    // behovsberäkning proposes neither the plate nor the lego.
    const after = await preview(w.admin.cookie, w.to.id);
    expect([after.manufacture.length, after.groups.length]).toEqual([0, 0]);
    const again = await create(w.admin.cookie, w.to.id, after);
    expect([again.statusCode, again.json().code]).toEqual([409, "nothing-to-supply"]);
    const requirements = await inject(w.admin.cookie, "GET", "/api/v1/planning/requirements?refresh=true&limit=100");
    const proposed = (requirements.json().rows as { articleId: string; proposalKind: string }[]).map((r) => [r.articleId, r.proposalKind]);
    expect(proposed.filter(([articleId]) => articleId === w.pl.id || articleId === w.h.id)).toEqual([]);
    expect(proposed.filter(([, kind]) => kind === "subcontract")).toEqual([]);
  });

  it("puts the rows on the supplier's oldest open draft; a draft appearing meanwhile is 409 supply-changed with nothing written", async () => {
    const w = await world();
    const shown = await preview(w.admin.cookie, w.to.id);
    const older = await inject(w.admin.cookie, "POST", "/api/v1/purchase-orders", { supplierId: w.plåt.id });
    expect(older.statusCode).toBe(201);
    const stale = await create(w.admin.cookie, w.to.id, shown);
    expect([stale.statusCode, stale.json().code]).toEqual([409, "supply-changed"]);
    const fresh = stale.json().result as ManufacturingSupplyPreview;
    expect(fresh.groups.find((g) => g.kind === "purchase")!.target?.purchaseOrderId).toBe(older.json().id);
    expect((await db.select().from(manufacturingOrders)).length).toBe(1);
    expect(await db.select().from(purchaseOrderRows)).toEqual([]);
    const res = await create(w.admin.cookie, w.to.id, fresh);
    expect(res.statusCode).toBe(201);
    expect((res.json() as CreateManufacturingSupplyResult).purchaseOrders.find((o) => o.kind === "purchase")).toMatchObject({
      id: older.json().id,
      created: false,
      rowCount: 2,
    });
  });

  it("a TO short only of a lagerstyrd article: the refill alone goes through Skapa ordrar", async () => {
    const w = await world();
    const only = await makeArticle("Q-1", "manufactured");
    await testArticleService.addBomComponent(only.id, { componentArticleId: w.ls.id, quantity: 3 });
    const to = await mfgService.createManufacturingOrder({ articleId: only.id, quantity: 2, dueDate: DUE }, w.admin.user.id);
    const shown = await preview(w.admin.cookie, to.id, "?withRefills=true");
    expect([shown.manufacture.length, shown.groups.length, shown.stock.map((s) => s.articleNumber)]).toEqual([0, 0, ["LS-1"]]);
    const nothing = await create(w.admin.cookie, to.id, shown);
    expect([nothing.statusCode, nothing.json().code]).toEqual([409, "nothing-to-supply"]);
    const refill = shown.stock[0]!.refills![0]!;
    const res = await create(w.admin.cookie, to.id, shown, {
      refills: [{ articleId: w.ls.id, kind: "purchase", quantity: refill.quantity, key: refill.key, reason: refill.reason }],
    });
    expect(res.statusCode).toBe(201);
    const result = res.json() as CreateManufacturingSupplyResult;
    expect([result.manufacturingOrders, result.purchaseOrders, result.refill!.purchaseOrders.length]).toEqual([[], [], 1]);
  });
});

describe("Skapa det som saknas på TO-kortet — who may", () => {
  it("a purchaser may read but not make a TO, a seller may not read, a read-only account writes nothing, Tillverkning may do it all", async () => {
    const w = await world();
    const buyer = await session(["inkop"]);
    const seller = await session(["forsaljning"]);
    const readOnly = await session(["tillverkning", "inkop"], { readOnly: true });
    const shown = await preview(buyer.cookie, w.to.id);
    expect((await inject(seller.cookie, "GET", `/api/v1/manufacturing-orders/${w.to.id}/supply`)).statusCode).toBe(403);
    for (const cookie of [buyer.cookie, seller.cookie, readOnly.cookie]) {
      expect((await create(cookie, w.to.id, shown)).statusCode).toBe(403);
    }
    expect((await db.select().from(manufacturingOrders)).length).toBe(1);
    const planner = await session(["tillverkning"]);
    expect((await create(planner.cookie, w.to.id, shown)).statusCode).toBe(201);
  });
});
