import { createArticleSchema, createCustomerSchema, createStockLocationSchema, updateSalesOrderRowSchema } from "@navet/shared";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import Fastify from "fastify";
import { eq, sql } from "drizzle-orm";
import { db, deliveryRows, salesOrders } from "@navet/db";
import { createArticleRepository } from "../src/modules/article/repository/article.repository.js";
import { createArticleService } from "../src/modules/article/service/article.service.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { salesRoutes } from "../src/modules/sales/routes/sales.routes.js";
import { createSalesRepository } from "../src/modules/sales/repository/sales.repository.js";
import { createInvoiceRepository } from "../src/modules/sales/repository/invoice.repository.js";
import { createSalesService } from "../src/modules/sales/service/sales.service.js";
import { SalesOrderCancelHasDeliveriesError } from "../src/modules/sales/service/sales.errors.js";
import { resolvePrice } from "../src/modules/sales/service/price-resolver.js";
import { createRegisterRepository } from "../src/modules/register/repository/register.repository.js";
import { createRegisterService } from "../src/modules/register/service/register.service.js";
import { createMailRepository } from "../src/modules/mail/repository/mail.repository.js";
import { createMailService } from "../src/modules/mail/service/mail.service.js";
import { createDocumentPdfService } from "../src/modules/mail/service/document-pdf.js";
import { createSystemRepository } from "../src/modules/system/repository/system.repository.js";
import { createSystemService } from "../src/modules/system/service/system.service.js";
import { createStockRepository } from "../src/modules/stock/repository/stock.repository.js";
import { createStockService } from "../src/modules/stock/service/stock.service.js";
import { parsed } from "./helpers/parsed.js";
import { insertPlannedManufacturingOrder } from "./helpers/planned-manufacturing-order.js";

// Leverera direkt från Bekräftad (the user's choice 2026-11-29): an order of
// purchased articles is delivered straight from Bekräftad, a partial
// delivery keeps the status, the last one makes it Levererad. Ångra
// utleverans from Levererad goes back to Bekräftad — or to Under
// tillverkning when the order has something to manufacture. A partly
// delivered Bekräftad order cannot be cancelled, and its delivered rows can
// be invoiced.

const articleService = createArticleService(createArticleRepository(db));
const authRepo = createAuthRepository(db);
const stockService = createStockService(createStockRepository(db));
const systemService = createSystemService(createSystemRepository(db));
const mailService = createMailService(createMailRepository(db), systemService, () => ({ async sendMail() {} }));
const salesService = createSalesService(
  createSalesRepository(db),
  createRegisterService(createRegisterRepository(db)),
  mailService,
  createDocumentPdfService(systemService),
  stockService,
  articleService,
  systemService,
  (query) => resolvePrice(db, query)
);
const invoiceRepo = createInvoiceRepository(db);

const TRUNCATE = sql`TRUNCATE manufacturing_orders, shipment_deliveries, shipments, delivery_rows, deliveries, sales_order_rows, sales_orders, customers, stock_transactions, stock_locations, warehouses, articles, users CASCADE`;

beforeEach(async () => {
  await db.execute(TRUNCATE);
});

afterAll(async () => {
  await db.execute(TRUNCATE);
});

async function setup(types: ("purchased" | "manufactured")[] = ["purchased"]) {
  const user = await authRepo.create({
    email: `deliver-confirmed-${crypto.randomUUID()}@example.com`,
    passwordHash: "not-a-real-hash",
    name: "Säljare",
    role: "admin",
  });
  const customer = await salesService.createCustomer(parsed(createCustomerSchema, { name: "Kund AB", active: true }));
  const warehouse = await stockService.createWarehouse({ name: "Huvudlager", active: true });
  const location = await stockService.createLocation(parsed(createStockLocationSchema, { warehouseId: warehouse!.id, name: "A1", active: true }));
  const articles = [];
  for (const type of types) {
    const article = await articleService.createArticle(parsed(createArticleSchema, {
      articleNumber: `ART-${type.slice(0, 3)}-${crypto.randomUUID().slice(0, 8)}`,
      name: type === "purchased" ? "Köpt plåt" : "Tillverkat bord",
      type,
      active: true,
    }));
    await stockService.recordTransaction({ articleId: article.id, locationId: location.id, quantityDelta: 10, transactionType: "inventory_adjustment" });
    articles.push(article);
  }
  const { order, rows } = await salesService.createQuote(
    { customerId: customer.id, confirm: true, rows: articles.map((a) => ({ articleId: a.id, quantity: 10, unitPrice: 10 })) },
    user.id
  );
  const app = Fastify();
  app.addHook("preHandler", async (req) => {
    req.user = user as any;
  });
  await app.register(salesRoutes, { service: salesService });
  return { app, user, customer, location, articles, order, rows };
}

const statusOf = async (orderId: string) =>
  (await db.select({ status: salesOrders.status }).from(salesOrders).where(eq(salesOrders.id, orderId)))[0]!.status;

async function undoAll(orderId: string, deliveryId: string, userId: string) {
  const parts = await db.select().from(deliveryRows).where(eq(deliveryRows.deliveryId, deliveryId));
  let last: { orderStatus: string } | null = null;
  for (const part of parts) last = await salesService.undoDeliveryRow(orderId, deliveryId, part.id, userId);
  return last!;
}

describe("Leverera direkt från Bekräftad", () => {
  it("delivers a Bekräftad order: a partial delivery keeps Bekräftad, the last one makes it Levererad", async () => {
    const { user, location, order, rows } = await setup();
    expect(order.status).toBe("confirmed");

    await salesService.deliverBatch(order.id, { locationId: location.id, rows: [{ rowId: rows[0]!.id, quantity: 4 }] }, user.id);
    expect(await statusOf(order.id)).toBe("confirmed");

    await salesService.deliverBatch(order.id, { locationId: location.id, rows: [{ rowId: rows[0]!.id, quantity: 6 }] }, user.id);
    expect(await statusOf(order.id)).toBe("delivered");
  });

  it("goes through the route too — POST /deliver answers 200 on a Bekräftad order", async () => {
    const { app, location, order, rows } = await setup();
    const res = await app.inject({
      method: "POST",
      url: `/sales-orders/${order.id}/deliver`,
      payload: { locationId: location.id, rows: [{ rowId: rows[0]!.id, quantity: 3 }] },
    });
    expect(res.statusCode).toBe(201);
    expect(await statusOf(order.id)).toBe("confirmed");
  });

  it("still refuses a quote and a cancelled order", async () => {
    const { app, user, customer, location, articles, order, rows } = await setup();
    const { order: quote, rows: quoteRows } = await salesService.createQuote(
      { customerId: customer.id, confirm: false, rows: [{ articleId: articles[0]!.id, quantity: 1, unitPrice: 10 }] },
      user.id
    );
    const onQuote = await app.inject({
      method: "POST",
      url: `/sales-orders/${quote.id}/deliver`,
      payload: { locationId: location.id, rows: [{ rowId: quoteRows[0]!.id, quantity: 1 }] },
    });
    expect(onQuote.statusCode).toBe(409);
    await salesService.cancel(order.id, user.id);
    const onCancelled = await app.inject({
      method: "POST",
      url: `/sales-orders/${order.id}/deliver`,
      payload: { locationId: location.id, rows: [{ rowId: rows[0]!.id, quantity: 1 }] },
    });
    expect(onCancelled.statusCode).toBe(409);
  });

  it("Ångra utleverans: Levererad → Bekräftad for purchased articles, and a partial undo keeps Bekräftad", async () => {
    const { user, location, order, rows } = await setup();
    const first = await salesService.deliverBatch(order.id, { locationId: location.id, rows: [{ rowId: rows[0]!.id, quantity: 4 }] }, user.id);
    expect((await undoAll(order.id, first.deliveryId, user.id)).orderStatus).toBe("confirmed");
    expect(await statusOf(order.id)).toBe("confirmed");

    const all = await salesService.deliverBatch(order.id, { locationId: location.id, rows: [{ rowId: rows[0]!.id, quantity: 10 }] }, user.id);
    expect(await statusOf(order.id)).toBe("delivered");
    expect((await undoAll(order.id, all.deliveryId, user.id)).orderStatus).toBe("confirmed");
    expect(await statusOf(order.id)).toBe("confirmed");
  });

  it("Ångra utleverans: Levererad → Under tillverkning when the order has a manufactured row", async () => {
    const { user, location, order, rows } = await setup(["purchased", "manufactured"]);
    const all = await salesService.deliverBatch(
      order.id,
      { locationId: location.id, rows: rows.map((r) => ({ rowId: r.id, quantity: 10 })) },
      user.id
    );
    expect(await statusOf(order.id)).toBe("delivered");
    expect((await undoAll(order.id, all.deliveryId, user.id)).orderStatus).toBe("in_production");
  });

  it("Ångra utleverans: Levererad → Under tillverkning when a live TO is linked to a row, not when it is cancelled", async () => {
    const { user, location, articles, order, rows } = await setup();
    const mo = await insertPlannedManufacturingOrder({ articleId: articles[0]!.id, quantity: 10, salesOrderRowId: rows[0]!.id });
    const first = await salesService.deliverBatch(order.id, { locationId: location.id, rows: [{ rowId: rows[0]!.id, quantity: 10 }] }, user.id);
    expect((await undoAll(order.id, first.deliveryId, user.id)).orderStatus).toBe("in_production");

    await salesService.setStatus(order.id, "confirmed", user.id);
    await db.execute(sql`update manufacturing_orders set status = 'cancelled' where id = ${mo.id}`);
    const second = await salesService.deliverBatch(order.id, { locationId: location.id, rows: [{ rowId: rows[0]!.id, quantity: 10 }] }, user.id);
    expect((await undoAll(order.id, second.deliveryId, user.id)).orderStatus).toBe("confirmed");
  });

  it("a row lowered to its delivered quantity on a partly delivered Bekräftad order makes it Levererad", async () => {
    const { user, location, order, rows } = await setup();
    await salesService.deliverBatch(order.id, { locationId: location.id, rows: [{ rowId: rows[0]!.id, quantity: 4 }] }, user.id);
    await salesService.updateRow(order.id, rows[0]!.id, parsed(updateSalesOrderRowSchema, { quantity: 4 }), user.id);
    expect(await statusOf(order.id)).toBe("delivered");
  });

  it("Avbryt order: refused once something is delivered (409 sales-order-cancel-has-deliveries), allowed before", async () => {
    const { app, user, customer, articles, location, order, rows } = await setup();
    await salesService.deliverBatch(order.id, { locationId: location.id, rows: [{ rowId: rows[0]!.id, quantity: 1 }] }, user.id);
    await expect(salesService.cancel(order.id, user.id)).rejects.toBeInstanceOf(SalesOrderCancelHasDeliveriesError);
    const res = await app.inject({ method: "POST", url: `/sales-orders/${order.id}/cancel` });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("sales-order-cancel-has-deliveries");
    expect(await statusOf(order.id)).toBe("confirmed");

    const { order: other } = await salesService.createQuote(
      { customerId: customer.id, confirm: true, rows: [{ articleId: articles[0]!.id, quantity: 2, unitPrice: 10 }] },
      user.id
    );
    await salesService.cancel(other.id, user.id);
    expect(await statusOf(other.id)).toBe("cancelled");
  });

  it("a cancel waiting on a delivery in flight sees its rows: refused, never cancelled with goods out", async () => {
    const { user, order, rows } = await setup();
    // Hold the order header as a delivery does at its end (rows → header);
    // the cancel queues on the header lock and reads the rows after it.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const lockTaken = new Promise<void>((resolve) => (locked = resolve));
    const delivery = db.transaction(async (tx) => {
      await tx.execute(sql`select id from sales_orders where id = ${order.id} for update`);
      await tx.execute(sql`update sales_order_rows set quantity_delivered = 1 where id = ${rows[0]!.id}`);
      locked();
      await held;
    });
    await lockTaken;
    const cancel = salesService.cancel(order.id, user.id);
    await new Promise((r) => setTimeout(r, 100));
    release();
    await delivery;
    await expect(cancel).rejects.toBeInstanceOf(SalesOrderCancelHasDeliveriesError);
    expect(await statusOf(order.id)).toBe("confirmed");
  });

  it("the delivered rows of a partly delivered Bekräftad order are invoiceable", async () => {
    const { user, customer, location, order, rows } = await setup();
    await salesService.deliverBatch(order.id, { locationId: location.id, rows: [{ rowId: rows[0]!.id, quantity: 4 }] }, user.id);
    const invoiceable = await invoiceRepo.listInvoiceableOrders(customer.id);
    const mine = invoiceable.find((o) => o.orderId === order.id);
    expect(mine?.rows.map((r) => r.rest)).toEqual([4]);
  });
});
