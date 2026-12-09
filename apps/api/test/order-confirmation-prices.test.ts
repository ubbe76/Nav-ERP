import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, asc, eq, sql } from "drizzle-orm";
import {
  articleStandardCostHistory,
  articleSupplierPriceBreaks,
  articleSupplierPriceHistory,
  articleSuppliers,
  articles,
  auditLog,
  db,
  permissionGroups,
  purchaseOrderRows,
  purchaseOrders,
  supplierOrderConfirmations,
  suppliers,
} from "@navet/db";
import { buildApp } from "../src/app.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";
import { stockholmToday } from "../src/modules/system/service/delivery-days.js";
import { FAKE_SUPPLIER } from "./helpers/invoice-pdf.js";
import { orderConfirmationPdf } from "./helpers/order-confirmation-pdf.js";

// Ordererkännandet: Uppdatera leverantörens pris and Uppdatera standardpris
// per order row (the user 2026-12-09) — through the real app: what the
// review is told, the catalog price the row's quantity uses (grundpris or
// staffel step), the standard price in SEK at the order's rate, both in
// Bekräfta ordern's transaction with their histories, the refusals and the
// permission. All data made up.

const authService = createAuthService(createAuthRepository(db), "unused", createAuditRepository(db));
const PASSWORD = "correcthorsebattery";
const TRUNCATE = sql`TRUNCATE supplier_order_confirmations, purchase_receipts, purchase_order_rows, purchase_orders,
  article_supplier_price_history, article_supplier_price_breaks, article_suppliers, article_standard_cost_history,
  supplier_contacts, suppliers, stock_transactions, articles, user_settings, users, audit_log CASCADE`;
const DELETE_GROUPS = sql`DELETE FROM permission_groups WHERE code LIKE 'FOP%'`;

let app: ReturnType<typeof buildApp>;
let cookie: string;

beforeAll(async () => {
  app = buildApp(db);
  await app.ready();
});
beforeEach(async () => {
  await db.execute(TRUNCATE);
  await db.execute(DELETE_GROUPS);
  const email = `oep-${crypto.randomUUID()}@example.com`;
  await authService.createUser({ email, password: PASSWORD, name: "Inköparen", role: "admin" });
  cookie = await login(email);
});
afterAll(async () => {
  await app.close();
  await db.execute(TRUNCATE);
  await db.execute(DELETE_GROUPS);
});

async function login(email: string) {
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PASSWORD } });
  expect(res.statusCode).toBe(200);
  return `session=${res.cookies.find((c) => c.name === "session")!.value}`;
}

async function userCookie(permissions: string[]) {
  const [group] = await db
    .insert(permissionGroups)
    .values({ code: `FOP${crypto.randomUUID().slice(0, 6)}`, name: "Ordererkännandets priser", permissions })
    .returning();
  const email = `user-${crypto.randomUUID()}@example.com`;
  await authService.createUser({ email, password: PASSWORD, name: "Användare", role: "user", permissionGroupId: group!.id });
  return login(email);
}

function call(method: "GET" | "POST" | "PATCH", url: string, payload?: unknown, as: string = cookie) {
  return app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { cookie: as, origin: "http://localhost" },
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });
}

function upload(data: Buffer, purchaseOrderId: string) {
  const boundary = "----navorderconfirmationprices";
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="oe.pdf"\r\nContent-Type: application/pdf\r\n\r\n`),
    data,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return app.inject({
    method: "POST",
    url: `/api/v1/order-confirmations?purchaseOrderId=${purchaseOrderId}`,
    payload: body,
    headers: { "content-type": `multipart/form-data; boundary=${boundary}`, cookie, origin: "http://localhost" },
  });
}

const TODAY = stockholmToday();
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

interface Setup {
  type?: "purchased" | "manufactured";
  standardCost?: number;
  catalog?: { price: number | null; currency?: string; priceBreaks?: { fromQuantity: number; price: number }[] } | null;
  order?: { currency: string; exchangeRate: string };
  quantity?: number;
  rowPrice?: number;
  // The price the confirmation says for the row (its interpretation).
  confirmedPrice: number;
}

// A supplier, an article (with its catalog row for the supplier unless
// null), a sent order with one row, and an ordererkännande uploaded from
// the card whose interpretation gives the row a price.
async function setup(opts: Setup) {
  const [supplier] = await db
    .insert(suppliers)
    .values({ supplierNumber: `L-OP-${crypto.randomUUID().slice(0, 4)}`, name: FAKE_SUPPLIER.name, orgNumber: FAKE_SUPPLIER.orgNumber, currency: "SEK" })
    .returning();
  const article = (
    await call("POST", "/articles", {
      articleNumber: `PL-${crypto.randomUUID().slice(0, 4)}`,
      name: "Plåt 2 mm",
      type: opts.type ?? "purchased",
      active: true,
      standardCost: opts.standardCost ?? 200,
    })
  ).json();
  if (opts.catalog !== null) {
    const catalog = opts.catalog ?? { price: 240 };
    const res = await call("POST", `/articles/${article.id}/suppliers`, {
      supplierId: supplier!.id,
      ...(catalog.price !== null ? { price: catalog.price } : {}),
      currency: catalog.currency ?? "SEK",
      isPrimary: true,
      ...(catalog.priceBreaks ? { priceBreaks: catalog.priceBreaks } : {}),
    });
    expect(res.statusCode).toBe(201);
  }
  const order = (await call("POST", "/purchase-orders", { supplierId: supplier!.id, expectedDeliveryDate: addDays(TODAY, 20) })).json();
  const row = (
    await call("POST", `/purchase-orders/${order.id}/rows`, { articleId: article.id, quantity: opts.quantity ?? 10, unitPrice: opts.rowPrice ?? 240 })
  ).json();
  await db
    .update(purchaseOrders)
    .set({ status: "sent", ...(opts.order ? { currency: opts.order.currency, exchangeRate: opts.order.exchangeRate } : {}) })
    .where(eq(purchaseOrders.id, order.id));

  const confirmation = (await upload(await orderConfirmationPdf({ delivery: addDays(TODAY, 14) }), order.id)).json().created[0];
  const detail = (await call("GET", `/order-confirmations/${confirmation.id}`)).json();
  await db
    .update(supplierOrderConfirmations)
    .set({
      result: {
        ...detail.result,
        rows: [
          {
            description: "Plåt 2 mm",
            supplierArticleNumber: null,
            quantity: opts.quantity ?? 10,
            unitPrice: opts.confirmedPrice,
            deliveryDate: null,
            articleId: article.id,
            purchaseOrderRowId: row.id,
            confidence: "high",
          },
        ],
      },
    })
    .where(eq(supplierOrderConfirmations.id, confirmation.id));
  return { supplier: supplier!, article, order, row, confirmation };
}

const apply = (confirmationId: string, payload: object, as: string = cookie) => call("POST", `/order-confirmations/${confirmationId}/apply`, payload, as);

async function catalogOf(articleId: string) {
  const [row] = await db.select().from(articleSuppliers).where(eq(articleSuppliers.articleId, articleId));
  const breaks = row
    ? await db
        .select({ fromQuantity: articleSupplierPriceBreaks.fromQuantity, price: articleSupplierPriceBreaks.price })
        .from(articleSupplierPriceBreaks)
        .where(eq(articleSupplierPriceBreaks.articleSupplierId, row.id))
        .orderBy(asc(articleSupplierPriceBreaks.fromQuantity))
    : [];
  return { price: row?.price ?? null, breaks };
}

async function standardCostOf(articleId: string) {
  const [row] = await db.select({ standardCost: articles.standardCost }).from(articles).where(eq(articles.id, articleId));
  return row!.standardCost;
}

describe("Ordererkännandet: leverantörens pris och standardpriset per rad", () => {
  it("tells the review the catalog price for the row's quantity and the standard price", async () => {
    const { confirmation } = await setup({ confirmedPrice: 250, catalog: { price: 240, priceBreaks: [{ fromQuantity: 5, price: 230 }] } });
    const detail = (await call("GET", `/order-confirmations/${confirmation.id}`)).json();
    expect(detail.purchaseOrder.exchangeRate).toBe("1.000000");
    expect(detail.purchaseOrderRows[0]).toMatchObject({
      baseUnitCode: "st",
      unitFactor: null,
      // 10 st: the step from 5 applies.
      supplierPrice: { current: 230, fromQuantity: 5, currency: "SEK", blocker: null },
      standardCost: { current: 200, blocker: null },
    });
  });

  it("writes the row's new price to the grundpris and the standard price in the same Bekräfta ordern", async () => {
    const { article, order, row, confirmation } = await setup({ confirmedPrice: 250 });
    const res = await apply(confirmation.id, {
      purchaseOrderId: order.id,
      rows: [{ rowId: row.id, unitPrice: 250, updateSupplierPrice: true, updateStandardCost: true }],
    });
    expect(res.statusCode).toBe(200);
    expect((await db.select().from(purchaseOrderRows).where(eq(purchaseOrderRows.id, row.id)))[0]!.unitPrice).toBe("250.0000");
    expect((await catalogOf(article.id)).price).toBe("250.0000");
    expect(await standardCostOf(article.id)).toBe("250.0000");

    // The histories: the catalog's snapshot (trigger) and the standard price's row.
    const catalogHistory = await db.select().from(articleSupplierPriceHistory).where(eq(articleSupplierPriceHistory.articleId, article.id));
    expect(catalogHistory.map((h) => h.price)).toContain("250.0000");
    const costHistory = await db.select().from(articleStandardCostHistory).where(eq(articleStandardCostHistory.articleId, article.id));
    expect(costHistory.map((h) => h.cost)).toContain("250.0000");

    const [logged] = await db.select().from(auditLog).where(and(eq(auditLog.entityId, order.orderNumber), eq(auditLog.action, "order_confirmation_applied")));
    expect(logged!.detail).toMatchObject({
      supplierPrices: [{ articleNumber: article.articleNumber, currency: "SEK", fromQuantity: null, before: 240, after: 250 }],
      standardCosts: [{ articleNumber: article.articleNumber, before: 200, after: 250 }],
    });
  });

  it("writes the staffel step the row's quantity uses, and leaves the grundpris", async () => {
    const { article, order, row, confirmation } = await setup({
      confirmedPrice: 225,
      catalog: { price: 240, priceBreaks: [{ fromQuantity: 5, price: 230 }, { fromQuantity: 50, price: 210 }] },
    });
    const res = await apply(confirmation.id, { purchaseOrderId: order.id, rows: [{ rowId: row.id, unitPrice: 225, updateSupplierPrice: true }] });
    expect(res.statusCode).toBe(200);
    const catalog = await catalogOf(article.id);
    expect(catalog.price).toBe("240.0000");
    expect(catalog.breaks).toEqual([
      { fromQuantity: "5.0000", price: "225.0000" },
      { fromQuantity: "50.0000", price: "210.0000" },
    ]);
    // Only the catalog was chosen: the standard price stays.
    expect(await standardCostOf(article.id)).toBe("200.0000");
  });

  it("the standard price is the purchase price in SEK at the order's rate; the catalog keeps the order's currency", async () => {
    const { article, order, row, confirmation } = await setup({
      confirmedPrice: 21,
      rowPrice: 20,
      catalog: { price: 20, currency: "EUR" },
      order: { currency: "EUR", exchangeRate: "11.5" },
    });
    const res = await apply(confirmation.id, {
      purchaseOrderId: order.id,
      rows: [{ rowId: row.id, unitPrice: 21, updateSupplierPrice: true, updateStandardCost: true }],
    });
    expect(res.statusCode).toBe(200);
    expect((await catalogOf(article.id)).price).toBe("21.0000");
    expect(await standardCostOf(article.id)).toBe("241.5000");
  });

  it("without Ändra pris the row's own price is what follows, and an equal price writes nothing", async () => {
    const { article, order, row, confirmation } = await setup({ confirmedPrice: 240, catalog: { price: 240 }, standardCost: 240 });
    const res = await apply(confirmation.id, {
      purchaseOrderId: order.id,
      rows: [{ rowId: row.id, updateSupplierPrice: true, updateStandardCost: true }],
    });
    expect(res.statusCode).toBe(200);
    expect((await catalogOf(article.id)).price).toBe("240.0000");
    expect(await db.select().from(articleStandardCostHistory).where(eq(articleStandardCostHistory.articleId, article.id))).toHaveLength(1);
    const [logged] = await db.select().from(auditLog).where(and(eq(auditLog.entityId, order.orderNumber), eq(auditLog.action, "order_confirmation_applied")));
    expect(logged!.detail).not.toHaveProperty("supplierPrices");
    expect(logged!.detail).not.toHaveProperty("standardCosts");
  });

  it("refuses what cannot follow — and then writes nothing at all", async () => {
    // A catalog in another currency than the order.
    const other = await setup({ confirmedPrice: 250, catalog: { price: 20, currency: "EUR" } });
    const currency = await apply(other.confirmation.id, {
      purchaseOrderId: other.order.id,
      rows: [{ rowId: other.row.id, unitPrice: 250, updateSupplierPrice: true }],
    });
    expect(currency.statusCode).toBe(409);
    expect(currency.json()).toMatchObject({ code: "order-confirmation-supplier-price", reason: "currency", rowId: other.row.id });
    expect((await db.select().from(purchaseOrderRows).where(eq(purchaseOrderRows.id, other.row.id)))[0]!.unitPrice).toBe("240.0000");
    const [stillOpen] = await db.select().from(supplierOrderConfirmations).where(eq(supplierOrderConfirmations.id, other.confirmation.id));
    expect(stillOpen!.status).not.toBe("applied");

    // No catalog row for the order's supplier.
    const none = await setup({ confirmedPrice: 250, catalog: null });
    const missing = await apply(none.confirmation.id, { purchaseOrderId: none.order.id, rows: [{ rowId: none.row.id, unitPrice: 250, updateSupplierPrice: true }] });
    expect(missing.statusCode).toBe(409);
    expect(missing.json()).toMatchObject({ code: "order-confirmation-supplier-price", reason: "no_catalog" });

    // A manufactured article's standard price is its calculation's.
    const made = await setup({ confirmedPrice: 250, type: "manufactured" });
    const manufactured = await apply(made.confirmation.id, {
      purchaseOrderId: made.order.id,
      rows: [{ rowId: made.row.id, unitPrice: 250, updateStandardCost: true }],
    });
    expect(manufactured.statusCode).toBe(409);
    expect(manufactured.json()).toMatchObject({ code: "order-confirmation-standard-cost", reason: "manufactured" });
    expect(await standardCostOf(made.article.id)).toBe("200.0000");
  });

  it("the standard price takes Artiklar; Inköp alone updates the supplier's price", async () => {
    const buyer = await userCookie(["inkop"]);
    const { article, order, row, confirmation } = await setup({ confirmedPrice: 250 });
    const refused = await apply(
      confirmation.id,
      { purchaseOrderId: order.id, rows: [{ rowId: row.id, unitPrice: 250, updateSupplierPrice: true, updateStandardCost: true }] },
      buyer
    );
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ code: "forbidden" });
    expect((await catalogOf(article.id)).price).toBe("240.0000");

    const allowed = await apply(confirmation.id, { purchaseOrderId: order.id, rows: [{ rowId: row.id, unitPrice: 250, updateSupplierPrice: true }] }, buyer);
    expect(allowed.statusCode).toBe(200);
    expect((await catalogOf(article.id)).price).toBe("250.0000");
    expect(await standardCostOf(article.id)).toBe("200.0000");
  });
});
