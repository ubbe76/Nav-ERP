// Påminnelse till leverantören (2026-12-08, the user: "Skapa en knapp för att
// påminna leverantör på inköpsorder om ordererkännande eller leverans …
// Tillåt att man skickar flera samtidigt"), through the real app with a fake
// mail transport: POST /purchase-orders/:id/reminders — Ordererkännande for a
// Skickad order, Leverans for an open one with rows left; the sender's
// template when no text is sent; {rader} filled with the rows left; the IO
// as PDF; email_log under the kind's type; Påmind on the card and the list;
// Skicka om; the warning limit setting. All data made up.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { auditLog, db, emailLog, purchaseOrderRows, purchaseOrders } from "@navet/db";
import { createArticleSchema, sendPurchaseReminderSchema, updateSystemSettingsSchema } from "@navet/shared";
import { buildApp } from "../src/app.js";
import { createArticleRepository } from "../src/modules/article/repository/article.repository.js";
import { createArticleService } from "../src/modules/article/service/article.service.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import type { MailTransportFactory } from "../src/modules/mail/service/mail.service.js";
import { reminderRowsText, type ReminderRow } from "../src/modules/purchase/service/reminder-rows.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";
import { parsed } from "./helpers/parsed.js";
import { testSystemService } from "./helpers/services.js";

interface SentMail {
  to: string;
  cc?: string[];
  subject: string;
  text: string;
  attachments: string[];
}
const sent: SentMail[] = [];
let failNext = false;
const fakeTransport: MailTransportFactory = () => ({
  async sendMail(opts) {
    if (failNext) {
      failNext = false;
      throw new Error("Connection refused");
    }
    sent.push({
      to: opts.to,
      cc: opts.cc,
      subject: opts.subject,
      text: String(opts.text ?? ""),
      attachments: (opts.attachments ?? []).map((a) => String(a.filename)),
    });
  },
});

const authService = createAuthService(createAuthRepository(db), "unused", createAuditRepository(db));
const articleService = createArticleService(createArticleRepository(db));

const PASSWORD = "correcthorsebattery";
const TABLES = sql`TRUNCATE audit_log, email_log, purchase_receipts, purchase_order_rows, purchase_orders, article_suppliers,
  supplier_contacts, suppliers, stock_transactions, articles, user_settings, users CASCADE`;

let app: ReturnType<typeof buildApp>;
let cookie: string;

beforeAll(async () => {
  app = buildApp(db, { mailTransport: fakeTransport });
  await app.ready();
});
beforeEach(async () => {
  await db.execute(TABLES);
  await testSystemService.updateSettings({ smtpHost: "smtp.test.local", smtpFromEmail: "erp@test.local" });
  sent.length = 0;
  failNext = false;
  const email = `paminnelse-${crypto.randomUUID()}@example.com`;
  await authService.createUser({ email, password: PASSWORD, name: "Inga Inköpare", role: "admin" });
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PASSWORD } });
  cookie = `session=${res.cookies.find((c) => c.name === "session")!.value}`;
});
afterAll(async () => {
  await app.close();
  await db.execute(TABLES);
});

function call(method: "GET" | "POST" | "PATCH", url: string, payload?: unknown) {
  return app.inject({ method, url: `/api/v1${url}`, headers: { cookie }, ...(payload !== undefined ? { payload: payload as object } : {}) });
}

// A Skickad order with two rows: 10 of the first (requested 2026-11-20 —
// overdue on any later day), 5 of the second (the order's date 2099-01-15).
async function sentOrder(opts: { language?: "sv" | "en"; orderEmail?: string | null } = {}) {
  const supplier = await call("POST", "/suppliers", {
    name: `Plåtleverantören ${crypto.randomUUID().slice(0, 4)}`,
    language: opts.language ?? "sv",
    ...(opts.orderEmail === null ? {} : { purchaseOrderEmail: opts.orderEmail ?? "order@example.com" }),
  });
  expect(supplier.statusCode).toBe(201);
  const make = async (name: string) =>
    articleService.createArticle(parsed(createArticleSchema, { articleNumber: `PM-${crypto.randomUUID().slice(0, 6)}`, name, type: "purchased", active: true }));
  const first = await make("Plåt 2 mm");
  const second = await make("Rör 40x40");
  const order = await call("POST", "/purchase-orders", { supplierId: supplier.json().id, expectedDeliveryDate: "2099-01-15" });
  expect(order.statusCode).toBe(201);
  const id = order.json().id as string;
  expect((await call("POST", `/purchase-orders/${id}/rows`, { articleId: first.id, quantity: 10, unitPrice: 100, expectedDeliveryDate: "2026-11-20" })).statusCode).toBe(201);
  expect((await call("POST", `/purchase-orders/${id}/rows`, { articleId: second.id, quantity: 5, unitPrice: 50 })).statusCode).toBe(201);
  if (opts.orderEmail !== null) {
    const mailed = await call("POST", `/purchase-orders/${id}/send-email`, { subject: "Inköpsorder", message: "Se bifogad." });
    expect(mailed.statusCode).toBe(200);
    sent.length = 0;
  } else {
    await db.update(purchaseOrders).set({ status: "sent" }).where(eq(purchaseOrders.id, id));
  }
  return { id, orderNumber: order.json().orderNumber as string, first, second };
}

// The order's reminders in the log (its own IO mail is there too).
async function reminderLogs(orderId: string) {
  return db
    .select()
    .from(emailLog)
    .where(and(eq(emailLog.documentId, orderId), sql`${emailLog.documentType} <> 'purchase_order'`))
    .orderBy(emailLog.createdAt);
}

async function remind(id: string, body: Record<string, unknown>) {
  return call("POST", `/purchase-orders/${id}/reminders`, body);
}

describe("Påminn om ordererkännande", () => {
  it("sends the sender's template, the IO as PDF, logs it under its own type and shows Påmind", async () => {
    const order = await sentOrder();
    const res = await remind(order.id, { kind: "confirmation" });
    expect(res.statusCode).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: "order@example.com", subject: `Påminnelse: ordererkännande för inköpsorder ${order.orderNumber}` });
    expect(sent[0]!.text).toContain(`ordererkännande för vår inköpsorder ${order.orderNumber}`);
    expect(sent[0]!.text).toContain("Inga Inköpare");
    expect(sent[0]!.attachments).toEqual([`${order.orderNumber}.pdf`]);

    const [log] = await reminderLogs(order.id);
    expect(log).toMatchObject({ documentType: "purchase_order_confirmation_reminder", status: "sent", recipient: "order@example.com" });
    const audit = await db.select().from(auditLog).where(and(eq(auditLog.entityType, "purchase_order"), eq(auditLog.action, "reminder_sent")));
    expect(audit.map((a) => a.detail)).toEqual([{ kind: "confirmation", to: "order@example.com" }]);

    // The status is left alone; Påmind on the card and in the list.
    const card = (await call("GET", `/purchase-orders/${order.id}`)).json();
    expect(card).toMatchObject({ status: "sent", lastReminder: { kind: "confirmation", at: expect.any(String) } });
    const list = (await call("GET", "/purchase-orders?sort=-lastReminder")).json();
    expect(list.rows[0]).toMatchObject({ id: order.id, lastReminder: { kind: "confirmation" } });
    const csv = await call("GET", "/purchase-orders/csv");
    expect(csv.body).toContain("ordererkännande");
  });

  it("applies only to a Skickad order — Bekräftad is the supplier's acknowledgement", async () => {
    const order = await sentOrder();
    expect((await call("POST", `/purchase-orders/${order.id}/confirm`)).statusCode).toBe(200);
    const refused = await remind(order.id, { kind: "confirmation" });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ code: "purchase-reminder-not-applicable", reason: "not-sent" });
    expect(sent).toHaveLength(0);
    expect(await reminderLogs(order.id)).toHaveLength(0);
  });
});

describe("Påminn om leverans", () => {
  it("lists the rows left with their dates in place of {rader} — overdue marked, received rows left out", async () => {
    const order = await sentOrder();
    await call("POST", `/purchase-orders/${order.id}/confirm`);
    const res = await remind(order.id, { kind: "delivery" });
    expect(res.statusCode).toBe(200);
    expect(sent[0]!.subject).toBe(`Påminnelse: leverans av inköpsorder ${order.orderNumber}`);
    // Bekräfta filled the confirmed dates from the requested ones.
    expect(sent[0]!.text).toContain(`- ${order.first.articleNumber} Plåt 2 mm: 10 st, bekräftat leveransdatum 2026-11-20 (försenad)`);
    expect(sent[0]!.text).toContain(`- ${order.second.articleNumber} Rör 40x40: 5 st, bekräftat leveransdatum 2099-01-15`);
    expect(sent[0]!.text).not.toContain("{rader}");
    const [log] = await reminderLogs(order.id);
    expect(log!.documentType).toBe("purchase_order_delivery_reminder");
    // The log keeps the text as sent (rows written in) for Skicka om.
    expect(log!.message).toContain("Plåt 2 mm: 10 st");

    // Half the first row received: only the rest of it, then nothing left.
    const rows = await db.select().from(purchaseOrderRows).where(eq(purchaseOrderRows.purchaseOrderId, order.id));
    const plate = rows.find((r) => r.articleId === order.first.id)!;
    await db.update(purchaseOrderRows).set({ quantityReceived: "6" }).where(eq(purchaseOrderRows.id, plate.id));
    await db.update(purchaseOrders).set({ status: "partially_received" }).where(eq(purchaseOrders.id, order.id));
    sent.length = 0;
    expect((await remind(order.id, { kind: "delivery" })).statusCode).toBe(200);
    expect(sent[0]!.text).toContain("Plåt 2 mm: 4 st");
    await db.update(purchaseOrderRows).set({ quantityReceived: sql`quantity_ordered` }).where(eq(purchaseOrderRows.purchaseOrderId, order.id));
    expect((await remind(order.id, { kind: "delivery" })).json()).toMatchObject({ reason: "nothing-left" });
    await db.update(purchaseOrders).set({ status: "closed" }).where(eq(purchaseOrders.id, order.id));
    expect((await remind(order.id, { kind: "delivery" })).json()).toMatchObject({ reason: "not-open" });
  });

  it("takes the dialog's own text, recipient and copy; {rader} only where written", async () => {
    const order = await sentOrder();
    const res = await remind(order.id, {
      kind: "delivery",
      to: "lager@example.com",
      cc: ["inkop@example.com"],
      subject: "Var är godset?",
      message: "Hej,\n\n{rader}\n\nMvh",
    });
    expect(res.statusCode).toBe(200);
    expect(sent[0]).toMatchObject({ to: "lager@example.com", cc: ["inkop@example.com"], subject: "Var är godset?" });
    expect(sent[0]!.text).toContain("önskat leveransdatum 2026-11-20 (försenad)");
    sent.length = 0;
    await remind(order.id, { kind: "delivery", subject: "Kort", message: "Bara en rad utan lista." });
    expect(sent[0]!.text).not.toContain("Plåt 2 mm");
    // Subject and message go together.
    expect(sendPurchaseReminderSchema.safeParse({ kind: "delivery", subject: "Ensam" }).success).toBe(false);
    expect((await remind(order.id, { kind: "delivery", subject: "Ensam" })).statusCode).toBe(400);
  });

  it("writes an English supplier's reminder in English", async () => {
    const order = await sentOrder({ language: "en" });
    await remind(order.id, { kind: "delivery" });
    expect(sent[0]!.subject).toBe(`Reminder: delivery of purchase order ${order.orderNumber}`);
    expect(sent[0]!.text).toContain("requested delivery date 2026-11-20 (overdue)");
  });
});

describe("refusals and Skicka om", () => {
  it("no address to fall back on is a 400; an unknown order a 404; a draft gets no reminder", async () => {
    const order = await sentOrder({ orderEmail: null });
    expect((await remind(order.id, { kind: "confirmation" })).json().code).toBe("purchase-order-recipient-missing");
    expect((await remind("00000000-0000-4000-8000-000000000000", { kind: "delivery" })).statusCode).toBe(404);
    await db.update(purchaseOrders).set({ status: "draft" }).where(eq(purchaseOrders.id, order.id));
    expect((await remind(order.id, { kind: "delivery", to: "x@example.com" })).json()).toMatchObject({ reason: "not-open" });
  });

  it("a failed reminder is logged and Skicka om sends the logged text again", async () => {
    const order = await sentOrder();
    failNext = true;
    expect((await remind(order.id, { kind: "delivery" })).statusCode).toBe(502);
    const [failed] = await reminderLogs(order.id);
    expect(failed).toMatchObject({ status: "failed", documentType: "purchase_order_delivery_reminder" });
    expect((await call("GET", `/purchase-orders/${order.id}`)).json().lastReminder).toBeNull();
    const resent = await call("POST", `/email-log/${failed!.id}/resend`);
    expect(resent.statusCode).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain("Plåt 2 mm: 10 st");
    expect((await call("GET", `/purchase-orders/${order.id}`)).json().lastReminder).toMatchObject({ kind: "delivery" });
  });
});

describe("Varna vid fler påminnelser än", () => {
  it("is 10 until set, a whole number 1–1000", async () => {
    expect((await testSystemService.getSettings()).purchaseReminderWarnLimit).toBe(10);
    expect((await testSystemService.updateSettings({ purchaseReminderWarnLimit: 25 })).purchaseReminderWarnLimit).toBe(25);
    expect(updateSystemSettingsSchema.safeParse({ purchaseReminderWarnLimit: 0 }).success).toBe(false);
    expect(updateSystemSettingsSchema.safeParse({ purchaseReminderWarnLimit: 2.5 }).success).toBe(false);
    await testSystemService.updateSettings({ purchaseReminderWarnLimit: 10 });
  });
});

describe("reminderRowsText", () => {
  const row = (over: Partial<ReminderRow>): ReminderRow => ({
    articleNumber: "1002",
    articleName: "Plåt",
    articleNameEn: "Sheet",
    quantityOrdered: "48",
    quantityReceived: "0",
    unitFactor: null,
    unitCode: "kg",
    unitCodeEn: null,
    expectedDeliveryDate: null,
    confirmedDeliveryDate: null,
    ...over,
  });
  it("shows the rest in the row's unit, confirmed before requested, the order's date last", () => {
    const order = { expectedDeliveryDate: "2026-12-20", confirmedDeliveryDate: null };
    expect(reminderRowsText(order, [row({ quantityReceived: "24", unitFactor: "0.041667", unitCode: "st" })], "sv", "2026-12-08")).toBe(
      "- 1002 Plåt: 1 st, önskat leveransdatum 2026-12-20"
    );
    expect(reminderRowsText(order, [row({ confirmedDeliveryDate: "2026-12-01" })], "en", "2026-12-08")).toBe(
      "- 1002 Sheet: 48 kg, confirmed delivery date 2026-12-01 (overdue)"
    );
    expect(reminderRowsText({ expectedDeliveryDate: null, confirmedDeliveryDate: null }, [row({})], "sv", "2026-12-08")).toBe(
      "- 1002 Plåt: 48 kg, inget leveransdatum"
    );
    expect(reminderRowsText(order, [row({ quantityReceived: "48" })], "sv", "2026-12-08")).toBe("");
  });
});

describe("the web's copy of the rule", () => {
  it("is the shared file byte for byte", () => {
    const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
    expect(read("../../web/lib/purchaseReminder.ts")).toBe(read("../../../packages/shared/src/purchase-reminder.ts"));
  });
});
