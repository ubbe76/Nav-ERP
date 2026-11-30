import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { auditLog, db, purchaseOrders } from "@navet/db";
import { createArticleSchema, createSupplierSchema, type SupplierChangePreview } from "@navet/shared";
import { buildApp } from "../src/app.js";
import { createArticleRepository } from "../src/modules/article/repository/article.repository.js";
import { createArticleService } from "../src/modules/article/service/article.service.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { createMailRepository } from "../src/modules/mail/repository/mail.repository.js";
import { createMailService } from "../src/modules/mail/service/mail.service.js";
import { createManufacturingRepository } from "../src/modules/manufacturing/repository/manufacturing.repository.js";
import { createManufacturingService } from "../src/modules/manufacturing/service/manufacturing.service.js";
import { createPurchaseRepository } from "../src/modules/purchase/repository/purchase.repository.js";
import { createPurchaseService } from "../src/modules/purchase/service/purchase.service.js";
import { createRegisterRepository } from "../src/modules/register/repository/register.repository.js";
import { createRegisterService } from "../src/modules/register/service/register.service.js";
import { createSalesRepository } from "../src/modules/sales/repository/sales.repository.js";
import { markSalesOrderInProduction } from "../src/modules/sales/service/production-transition.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";
import { parsed } from "./helpers/parsed.js";
import { fact, pdfText } from "./helpers/pdf.js";
import { testArticleService, testDocumentPdfService, testSystemService } from "./helpers/services.js";

// Leverantörens ordernummer på inköpsordern (0238): set on create and by the
// header PATCH (trimmed, blank = none, the header's status rule), printed as
// Ert ordernummer on the PO document, searched by the list, a CSV column,
// and cleared by Byt leverantör (the old supplier's number) with the audit
// keeping it. Through the real app; all data made up.

const auditRepository = createAuditRepository(db);
const authService = createAuthService(createAuthRepository(db), "unused", auditRepository);
const articleService = createArticleService(createArticleRepository(db));
const registerService = createRegisterService(createRegisterRepository(db));
const salesRepository = createSalesRepository(db);
const mfgService = createManufacturingService(createManufacturingRepository(db), testDocumentPdfService, testArticleService, {
  findRowForManufacturing: salesRepository.findRowForManufacturing,
  lockRowForManufacturing: salesRepository.lockRowForManufacturing,
  markInProduction: markSalesOrderInProduction,
});
// Fixtures only — the code under test runs behind the app's own service.
const fixtures = createPurchaseService(
  createPurchaseRepository(db),
  registerService,
  createMailService(createMailRepository(db), testSystemService),
  testDocumentPdfService,
  testArticleService,
  testSystemService,
  mfgService
);

const PASSWORD = "correcthorsebattery";
const TABLES = sql`TRUNCATE audit_log, purchase_receipts, purchase_order_rows, purchase_orders, supplier_contacts, suppliers,
  stock_transactions, articles, user_settings, users CASCADE`;

let app: ReturnType<typeof buildApp>;
let cookie: string;

beforeAll(async () => {
  app = buildApp(db);
  await app.ready();
});
beforeEach(async () => {
  await db.execute(TABLES);
  const email = `levnr-${crypto.randomUUID()}@example.com`;
  await authService.createUser({ email, password: PASSWORD, name: "Inköparen", role: "admin" });
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PASSWORD } });
  expect(res.statusCode).toBe(200);
  cookie = `session=${res.cookies.find((c) => c.name === "session")!.value}`;
});
afterAll(async () => {
  await app.close();
  await db.execute(TABLES);
});

function call(method: "GET" | "POST" | "PATCH", url: string, payload?: unknown) {
  return app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { cookie, origin: "http://localhost" },
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });
}

async function supplier(name: string) {
  return fixtures.createSupplier(parsed(createSupplierSchema, { name, active: true }));
}

async function newOrder(supplierId: string, extra: Record<string, unknown> = {}) {
  const res = await call("POST", "/purchase-orders", { supplierId, ...extra });
  expect(res.statusCode).toBe(201);
  return res.json() as { id: string; orderNumber: string; supplierOrderNumber: string | null; revision: number };
}

async function stored(id: string) {
  const [row] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id));
  return row!;
}

describe("Leverantörens ordernummer", () => {
  it("is set on create, trimmed, and blank is none", async () => {
    const s = await supplier("Bultgrossisten AB");
    expect((await newOrder(s.id, { supplierOrderNumber: "  SO-88410 " })).supplierOrderNumber).toBe("SO-88410");
    expect((await newOrder(s.id, { supplierOrderNumber: "" })).supplierOrderNumber).toBeNull();
    expect((await newOrder(s.id)).supplierOrderNumber).toBeNull();
    const tooLong = await call("POST", "/purchase-orders", { supplierId: s.id, supplierOrderNumber: "N".repeat(51) });
    expect(tooLong.statusCode).toBe(400);
  });

  it("is changed and cleared by the header PATCH, without a revision when asked not to", async () => {
    const s = await supplier("Bultgrossisten AB");
    const order = await newOrder(s.id);
    const set = await call("PATCH", `/purchase-orders/${order.id}`, { supplierOrderNumber: " 4711-B ", bumpRevision: false });
    expect(set.statusCode).toBe(200);
    expect(set.json()).toMatchObject({ supplierOrderNumber: "4711-B", revision: order.revision });
    expect((await call("GET", `/purchase-orders/${order.id}`)).json()).toMatchObject({ supplierOrderNumber: "4711-B" });

    const blank = await call("PATCH", `/purchase-orders/${order.id}`, { supplierOrderNumber: "  ", bumpRevision: false });
    expect(blank.json().supplierOrderNumber).toBeNull();
    await call("PATCH", `/purchase-orders/${order.id}`, { supplierOrderNumber: "4711-B", bumpRevision: false });
    const cleared = await call("PATCH", `/purchase-orders/${order.id}`, { supplierOrderNumber: null, bumpRevision: false });
    expect(cleared.json().supplierOrderNumber).toBeNull();
    // A PATCH without the field leaves it alone.
    await call("PATCH", `/purchase-orders/${order.id}`, { supplierOrderNumber: "4711-C", bumpRevision: false });
    await call("PATCH", `/purchase-orders/${order.id}`, { note: "Ring före leverans", bumpRevision: false });
    expect((await stored(order.id)).supplierOrderNumber).toBe("4711-C");
  });

  it("follows the header's status rule: not on a closed order", async () => {
    const s = await supplier("Bultgrossisten AB");
    const order = await newOrder(s.id);
    await db.update(purchaseOrders).set({ status: "closed" }).where(eq(purchaseOrders.id, order.id));
    const res = await call("PATCH", `/purchase-orders/${order.id}`, { supplierOrderNumber: "4711", bumpRevision: false });
    expect(res.statusCode).toBe(409);
    expect((await stored(order.id)).supplierOrderNumber).toBeNull();
  });

  it("is printed as Ert ordernummer on the purchase order", async () => {
    const s = await supplier("Bultgrossisten AB");
    const order = await newOrder(s.id, { supplierOrderNumber: "SO-88410" });
    const res = await call("GET", `/purchase-orders/${order.id}/pdf`);
    expect(res.statusCode).toBe(200);
    expect(pdfText(res.rawPayload)).toContain(fact("Ert ordernummer", "SO-88410"));

    const without = await newOrder(s.id);
    expect(pdfText((await call("GET", `/purchase-orders/${without.id}/pdf`)).rawPayload)).not.toContain("Ert ordernummer");
  });

  it("is found by the list's search and is a column in the export", async () => {
    const s = await supplier("Bultgrossisten AB");
    const wanted = await newOrder(s.id, { supplierOrderNumber: "SO-88410" });
    await newOrder(s.id, { supplierOrderNumber: "SO-12000" });
    const list = await call("GET", "/purchase-orders?search=88410");
    expect(list.json()).toMatchObject({ total: 1, rows: [{ id: wanted.id, supplierOrderNumber: "SO-88410" }] });

    const csv = await call("GET", "/purchase-orders/csv?search=88410");
    expect(csv.statusCode).toBe(200);
    const [header, line] = csv.body.replace(/^﻿/, "").split(/\r?\n/);
    const columns = header!.split(";");
    const index = columns.indexOf("Leverantörens ordernummer");
    expect(index).toBeGreaterThan(-1);
    expect(line!.split(";")[index]).toBe("SO-88410");
  });

  it("is cleared by Byt leverantör, shown in the preview and kept in the history", async () => {
    const from = await supplier("Bultgrossisten AB");
    const to = await supplier("Skruvhuset AB");
    const art = await articleService.createArticle(parsed(createArticleSchema, { articleNumber: "BLT-10", name: "Bult M10", type: "purchased", active: true }));
    const order = await newOrder(from.id, { supplierOrderNumber: "SO-88410" });
    const row = await call("POST", `/purchase-orders/${order.id}/rows`, { articleId: art.id, quantity: 10, unitPrice: 2 });
    expect(row.statusCode).toBe(201);

    const preview = await call("POST", `/purchase-orders/${order.id}/change-supplier/preview`, { supplierId: to.id });
    expect(preview.statusCode).toBe(200);
    const p = preview.json() as SupplierChangePreview;
    expect(p.supplierOrderNumber).toBe("SO-88410");

    const res = await call("POST", `/purchase-orders/${order.id}/change-supplier`, {
      supplierId: to.id,
      expected: {
        supplierId: p.from.supplierId,
        currency: p.to.currency,
        exchangeRate: p.to.exchangeRate,
        rows: p.rows.map((r) => ({ rowId: r.rowId, unitPrice: r.after.unitPrice, setupPrice: r.after.setupPrice })),
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().order.supplierOrderNumber).toBeNull();
    expect((await stored(order.id)).supplierOrderNumber).toBeNull();
    const [entry] = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityId, order.orderNumber), eq(auditLog.action, "supplier_changed")));
    expect((entry!.detail as { before: Record<string, unknown> }).before.supplierOrderNumber).toBe("SO-88410");

    // Nothing to clear: the preview says null and the history has no key.
    const plain = await newOrder(from.id);
    const plainPreview = await call("POST", `/purchase-orders/${plain.id}/change-supplier/preview`, { supplierId: to.id });
    expect(plainPreview.json().supplierOrderNumber).toBeNull();
  });
});
