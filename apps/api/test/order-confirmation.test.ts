import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { auditLog, db, permissionGroups, purchaseOrderRows, purchaseOrders, supplierOrderConfirmations, suppliers } from "@navet/db";
import { buildApp } from "../src/app.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";
import { stockholmToday } from "../src/modules/system/service/delivery-days.js";
import { FAKE_SUPPLIER } from "./helpers/invoice-pdf.js";
import { orderConfirmationPdf } from "./helpers/order-confirmation-pdf.js";

// Ordererkännanden through the real app: upload from the inbox and from the
// purchase order card, the rules and the order matching, Bekräfta ordern in
// one transaction (the supplier's number, the dates, a chosen price and
// quantity, Bekräftad, the revision only for content), the order's
// Dokument list, the statuses (avvisa, återställ, radera, twice), the error
// codes and the permissions. All data made up.

const authService = createAuthService(createAuthRepository(db), "unused", createAuditRepository(db));
const PASSWORD = "correcthorsebattery";
const TRUNCATE = sql`TRUNCATE supplier_order_confirmations, purchase_receipts, purchase_order_rows, purchase_orders, article_suppliers,
  supplier_contacts, suppliers, stock_transactions, articles, user_settings, users, audit_log CASCADE`;
const DELETE_GROUPS = sql`DELETE FROM permission_groups WHERE code LIKE 'FOE%'`;

let app: ReturnType<typeof buildApp>;
let cookie: string;

beforeAll(async () => {
  app = buildApp(db);
  await app.ready();
});
beforeEach(async () => {
  await db.execute(TRUNCATE);
  await db.execute(DELETE_GROUPS);
  const email = `oe-${crypto.randomUUID()}@example.com`;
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

async function userCookie(permissions: string[], readOnly = false) {
  const [group] = await db
    .insert(permissionGroups)
    .values({ code: `FOE${crypto.randomUUID().slice(0, 6)}`, name: "Ordererkännanden", permissions })
    .returning();
  const email = `user-${crypto.randomUUID()}@example.com`;
  await authService.createUser({ email, password: PASSWORD, name: "Användare", role: "user", permissionGroupId: group!.id, readOnly });
  return login(email);
}

function call(method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: unknown, as: string = cookie) {
  return app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { cookie: as, origin: "http://localhost" },
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });
}

function upload(files: { filename: string; data: Buffer; contentType?: string }[], purchaseOrderId?: string, as: string = cookie) {
  const boundary = "----navorderconfirmationtest";
  const parts: Buffer[] = [];
  for (const file of files) {
    parts.push(
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${file.filename}"\r\nContent-Type: ${file.contentType ?? "application/pdf"}\r\n\r\n`)
    );
    parts.push(file.data);
    parts.push(Buffer.from("\r\n"));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return app.inject({
    method: "POST",
    url: `/api/v1/order-confirmations${purchaseOrderId ? `?purchaseOrderId=${purchaseOrderId}` : ""}`,
    payload: Buffer.concat(parts),
    headers: { "content-type": `multipart/form-data; boundary=${boundary}`, cookie: as, origin: "http://localhost" },
  });
}

const TODAY = stockholmToday();
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

// The supplier (with the fake org number the PDFs print), an article and an
// order with one row, sent to the supplier.
async function setup(status: "draft" | "sent" = "sent") {
  const [supplier] = await db
    .insert(suppliers)
    .values({ supplierNumber: `L-OE-${crypto.randomUUID().slice(0, 4)}`, name: FAKE_SUPPLIER.name, orgNumber: FAKE_SUPPLIER.orgNumber, currency: "SEK" })
    .returning();
  const article = (await call("POST", "/articles", { articleNumber: `PL-${crypto.randomUUID().slice(0, 4)}`, name: "Plåt 2 mm", type: "purchased", active: true })).json();
  const order = (await call("POST", "/purchase-orders", { supplierId: supplier!.id, expectedDeliveryDate: addDays(TODAY, 20) })).json();
  const row = (await call("POST", `/purchase-orders/${order.id}/rows`, { articleId: article.id, quantity: 10, unitPrice: 240 })).json();
  if (status === "sent") await db.update(purchaseOrders).set({ status: "sent" }).where(eq(purchaseOrders.id, order.id));
  // The revision after the row (adding it bumped the order's).
  const [current] = await db.select({ revision: purchaseOrders.revision }).from(purchaseOrders).where(eq(purchaseOrders.id, order.id));
  return { supplier: supplier!, article, order: { ...order, revision: current!.revision }, row };
}

async function stored(orderId: string) {
  const [order] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, orderId));
  const rows = await db.select().from(purchaseOrderRows).where(eq(purchaseOrderRows.purchaseOrderId, orderId));
  return { order: order!, rows };
}

describe("/order-confirmations", () => {
  it("reads a confirmation uploaded from the card for that order", async () => {
    const { order, supplier } = await setup();
    const pdf = await orderConfirmationPdf({ supplierOrder: "SO-77812", date: TODAY, delivery: addDays(TODAY, 14) });
    const res = await upload([{ filename: "oe.pdf", data: pdf }], order.id);
    expect(res.statusCode).toBe(201);
    const created = res.json().created[0];
    expect(created).toMatchObject({ source: "card", status: "interpreted", purchaseOrderId: order.id, orderNumber: order.orderNumber, supplierName: supplier.name });
    expect(created.confirmationNumber).toMatch(/^OE-\d+$/);

    const detail = (await call("GET", `/order-confirmations/${created.id}`)).json();
    expect(detail.result.supplierOrderNumber.value).toBe("SO-77812");
    expect(detail.result.deliveryDate.value).toBe(addDays(TODAY, 14));
    expect(detail.result.purchaseOrderId).toMatchObject({ value: order.id, confidence: "high" });
    expect(detail.purchaseOrder).toMatchObject({ id: order.id, orderNumber: order.orderNumber, status: "sent" });
    expect(detail.purchaseOrderRows).toEqual([expect.objectContaining({ quantity: 10, unitPrice: 240, quantityReceived: 0 })]);
    expect(detail.candidates.map((c: { id: string }) => c.id)).toEqual([order.id]);

    const file = await call("GET", `/order-confirmations/${created.id}/file`);
    expect(file.statusCode).toBe(200);
    expect(file.headers["content-type"]).toBe("application/pdf");
    expect(file.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("finds the order from the inbox on our number, or on its Leverantörens ordernummer", async () => {
    const { order } = await setup();
    const named = await upload([{ filename: "a.pdf", data: await orderConfirmationPdf({ ourOrder: order.orderNumber, delivery: addDays(TODAY, 10) }) }]);
    expect(named.json().created[0]).toMatchObject({ source: "upload", purchaseOrderId: order.id });
    const detail = (await call("GET", `/order-confirmations/${named.json().created[0].id}`)).json();
    expect(detail.result.purchaseOrderId).toMatchObject({ value: order.id, confidence: "high", source: "rules" });

    await db.update(purchaseOrders).set({ supplierOrderNumber: "SO-55501" }).where(eq(purchaseOrders.id, order.id));
    const bySupplierNumber = await upload([{ filename: "b.pdf", data: await orderConfirmationPdf({ supplierOrder: "SO-55501", delivery: addDays(TODAY, 11) }) }]);
    const second = (await call("GET", `/order-confirmations/${bySupplierNumber.json().created[0].id}`)).json();
    expect(second.result.purchaseOrderId).toMatchObject({ value: order.id, confidence: "high" });
  });

  it("Bekräfta ordern: the supplier's number, the dates and a chosen price in one go, Bekräftad, one revision", async () => {
    const { order, row } = await setup();
    const confirmation = (await upload([{ filename: "oe.pdf", data: await orderConfirmationPdf({ delivery: addDays(TODAY, 14) }) }], order.id)).json().created[0];
    const delivery = addDays(TODAY, 14);
    const rowDate = addDays(TODAY, 16);
    const res = await call("POST", `/order-confirmations/${confirmation.id}/apply`, {
      purchaseOrderId: order.id,
      supplierOrderNumber: " SO-77812 ",
      confirmedDeliveryDate: delivery,
      rows: [{ rowId: row.id, confirmedDeliveryDate: rowDate, unitPrice: 250 }],
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: "applied", purchaseOrderId: order.id });

    const after = await stored(order.id);
    expect(after.order).toMatchObject({ status: "confirmed", supplierOrderNumber: "SO-77812", confirmedDeliveryDate: delivery, revision: order.revision + 1 });
    expect(after.order.confirmedAt).not.toBeNull();
    expect(after.rows[0]).toMatchObject({ confirmedDeliveryDate: rowDate, unitPrice: "250.0000", quantityOrdered: "10.0000" });

    const io = (await call("GET", `/purchase-orders/${order.id}`)).json();
    expect(io.orderConfirmations).toEqual([expect.objectContaining({ id: confirmation.id, status: "applied", confirmationNumber: confirmation.confirmationNumber })]);

    const [logged] = await db.select().from(auditLog).where(and(eq(auditLog.entityId, order.orderNumber), eq(auditLog.action, "order_confirmation_applied")));
    expect(logged!.detail).toMatchObject({
      confirmationNumber: confirmation.confirmationNumber,
      statusBefore: "sent",
      status: "confirmed",
      supplierOrderNumber: { before: null, after: "SO-77812" },
      revisionBumped: true,
    });
    // Applied once: a second Bekräfta ordern is refused.
    const again = await call("POST", `/order-confirmations/${confirmation.id}/apply`, { purchaseOrderId: order.id });
    expect(again.statusCode).toBe(409);
  });

  it("without dates on the paper: the Bekräfta fill, no revision", async () => {
    const { order } = await setup();
    const confirmation = (await upload([{ filename: "oe.pdf", data: await orderConfirmationPdf({}) }])).json().created[0];
    const res = await call("POST", `/order-confirmations/${confirmation.id}/apply`, { purchaseOrderId: order.id });
    expect(res.statusCode).toBe(200);
    const after = await stored(order.id);
    expect(after.order).toMatchObject({ status: "confirmed", confirmedDeliveryDate: addDays(TODAY, 20), revision: order.revision });
  });

  it("applies the dates to an order already confirmed without changing its status", async () => {
    const { order } = await setup();
    await db.update(purchaseOrders).set({ status: "confirmed", confirmedAt: new Date(), confirmedDeliveryDate: addDays(TODAY, 20) }).where(eq(purchaseOrders.id, order.id));
    const confirmation = (await upload([{ filename: "rev.pdf", data: await orderConfirmationPdf({ delivery: addDays(TODAY, 25) }) }], order.id)).json().created[0];
    const res = await call("POST", `/order-confirmations/${confirmation.id}/apply`, { purchaseOrderId: order.id, confirmedDeliveryDate: addDays(TODAY, 25) });
    expect(res.statusCode).toBe(200);
    expect((await stored(order.id)).order).toMatchObject({ status: "confirmed", confirmedDeliveryDate: addDays(TODAY, 25), revision: order.revision });
  });

  it("refuses a quantity under the received one, and an order that is not open", async () => {
    const { order, row } = await setup();
    await db.update(purchaseOrderRows).set({ quantityReceived: "4" }).where(eq(purchaseOrderRows.id, row.id));
    await db.update(purchaseOrders).set({ status: "partially_received" }).where(eq(purchaseOrders.id, order.id));
    const confirmation = (await upload([{ filename: "oe.pdf", data: await orderConfirmationPdf({}) }], order.id)).json().created[0];
    const tooFew = await call("POST", `/order-confirmations/${confirmation.id}/apply`, { purchaseOrderId: order.id, rows: [{ rowId: row.id, quantity: 3 }] });
    expect(tooFew.statusCode).toBe(409);
    expect((await stored(order.id)).rows[0]!.quantityOrdered).toBe("10.0000");
    const [still] = await db.select().from(supplierOrderConfirmations).where(eq(supplierOrderConfirmations.id, confirmation.id));
    expect(still!.status).toBe("interpreted");

    await db.update(purchaseOrders).set({ status: "closed" }).where(eq(purchaseOrders.id, order.id));
    const closed = await call("POST", `/order-confirmations/${confirmation.id}/apply`, { purchaseOrderId: order.id });
    expect(closed.statusCode).toBe(409);
    const fromCard = await upload([{ filename: "other.pdf", data: await orderConfirmationPdf({ supplierOrder: "SO-1" }) }], order.id);
    expect(fromCard.statusCode).toBe(409);
    expect(fromCard.json().code).toBe("order-confirmation-order-closed");
  });

  it("lowers a quantity on a partly received order to the received one, which closes it", async () => {
    const { order, row } = await setup();
    await db.update(purchaseOrderRows).set({ quantityReceived: "4" }).where(eq(purchaseOrderRows.id, row.id));
    await db.update(purchaseOrders).set({ status: "partially_received" }).where(eq(purchaseOrders.id, order.id));
    const confirmation = (await upload([{ filename: "oe.pdf", data: await orderConfirmationPdf({}) }], order.id)).json().created[0];
    const res = await call("POST", `/order-confirmations/${confirmation.id}/apply`, { purchaseOrderId: order.id, rows: [{ rowId: row.id, quantity: 4 }] });
    expect(res.statusCode).toBe(200);
    expect((await stored(order.id)).order).toMatchObject({ status: "closed", revision: order.revision + 1 });
  });

  it("reports duplicates, rejects, restores and deletes only a rejected one", async () => {
    await setup();
    const pdf = await orderConfirmationPdf({ supplierOrder: "SO-9" });
    const first = (await upload([{ filename: "oe.pdf", data: pdf }])).json().created[0];
    const duplicate = await upload([{ filename: "igen.pdf", data: pdf }]);
    expect(duplicate.statusCode).toBe(200);
    expect(duplicate.json().duplicates).toEqual([{ filename: "igen.pdf", existing: expect.objectContaining({ id: first.id }) }]);

    expect((await call("DELETE", `/order-confirmations/${first.id}`)).statusCode).toBe(409);
    expect((await call("POST", `/order-confirmations/${first.id}/reject`, { reason: "Fel leverantör" })).json()).toMatchObject({ status: "rejected", rejectedReason: "Fel leverantör" });
    expect((await call("POST", `/order-confirmations/${first.id}/restore`)).json()).toMatchObject({ status: "interpreted" });
    await call("POST", `/order-confirmations/${first.id}/reject`, { reason: "Dubblett" });
    expect((await call("DELETE", `/order-confirmations/${first.id}`)).statusCode).toBe(204);
    expect((await call("GET", `/order-confirmations/${first.id}`)).statusCode).toBe(404);
    const list = (await call("GET", "/order-confirmations?status=all")).json();
    expect(list.total).toBe(0);
  });

  it("lists by tab and searches the supplier's number", async () => {
    const { order } = await setup();
    const a = (await upload([{ filename: "a.pdf", data: await orderConfirmationPdf({ supplierOrder: "SO-111" }) }], order.id)).json().created[0];
    await upload([{ filename: "b.pdf", data: await orderConfirmationPdf({ supplierOrder: "SO-222" }) }]);
    await call("POST", `/order-confirmations/${a.id}/apply`, { purchaseOrderId: order.id });
    expect((await call("GET", "/order-confirmations")).json().total).toBe(1);
    expect((await call("GET", "/order-confirmations?status=applied")).json().rows.map((r: { id: string }) => r.id)).toEqual([a.id]);
    const found = (await call("GET", "/order-confirmations?status=all&search=SO-222")).json();
    expect(found.rows).toEqual([expect.objectContaining({ filename: "b.pdf", supplierOrderNumber: "SO-222" })]);
  });

  it("reads with office, writes with Inköp, never with a read-only account", async () => {
    const { order } = await setup();
    const pdf = await orderConfirmationPdf({});
    const created = (await upload([{ filename: "oe.pdf", data: pdf }], order.id)).json().created[0];
    const sales = await userCookie(["forsaljning"]);
    expect((await call("GET", "/order-confirmations", undefined, sales)).statusCode).toBe(200);
    expect((await call("POST", `/order-confirmations/${created.id}/apply`, { purchaseOrderId: order.id }, sales)).statusCode).toBe(403);
    const readOnly = await userCookie(["inkop"], true);
    expect((await upload([{ filename: "x.pdf", data: await orderConfirmationPdf({ supplierOrder: "SO-RO" }) }], undefined, readOnly)).statusCode).toBe(403);
    const buyer = await userCookie(["inkop"]);
    expect((await call("POST", `/order-confirmations/${created.id}/apply`, { purchaseOrderId: order.id }, buyer)).statusCode).toBe(200);
  });
});
