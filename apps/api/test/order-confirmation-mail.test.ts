import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { asc, eq, like, sql } from "drizzle-orm";
import { db, orderConfirmationMailLog, purchaseOrders, supplierOrderConfirmations, suppliers, systemSettings } from "@navet/db";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";
import { createSystemRepository } from "../src/modules/system/repository/system.repository.js";
import { createSystemService } from "../src/modules/system/service/system.service.js";
import { createInvoiceScanRepository } from "../src/modules/purchase/repository/invoice-scan.repository.js";
import { createInvoiceScanSettingsService } from "../src/modules/purchase/service/invoice-scan-settings.service.js";
import { createOrderConfirmationRepository } from "../src/modules/purchase/repository/order-confirmation.repository.js";
import { createOrderConfirmationService } from "../src/modules/purchase/service/order-confirmation.service.js";
import { createOrderConfirmationMailService } from "../src/modules/purchase/service/order-confirmation-mail.service.js";
import { createAlertsRepository } from "../src/modules/alerts/repository/alerts.repository.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { buildLetter, createFakeInvoiceMailbox } from "./helpers/fake-invoice-mailbox.js";
import { createFakeInvoiceInterpreter } from "./helpers/fake-invoice-interpreter.js";
import { FAKE_SUPPLIER } from "./helpers/invoice-pdf.js";
import { orderConfirmationPdf } from "./helpers/order-confirmation-pdf.js";
import { InvoiceMailboxError } from "../src/modules/purchase/service/invoice-scan/invoice-mailbox.js";

// Ordererkännanden, step 4 — their own e-mail box: the shared mail job with
// the confirmations as target (a letter's PDF becomes an OE post with source
// email, interpreted by the rules and matched to the order), the log, the
// idempotency key, the settings nested under orderConfirmationMail (their own
// keys, the password rule), Testa anslutning and the alert's state. The fake
// mailbox serves real MIME. All data made up.

const PASSWORD = "hemligt-losen-456";
const audit = createAuditRepository(db);
const systemService = createSystemService(createSystemRepository(db));
const fake = createFakeInvoiceInterpreter();
const mailbox = createFakeInvoiceMailbox();
const scanRepo = createInvoiceScanRepository(db);
const settings = createInvoiceScanSettingsService({ repo: scanRepo, audit, interpreters: fake.factory });
const repo = createOrderConfirmationRepository(db);
const service = createOrderConfirmationService({
  repo,
  // Bekräfta ordern is never reached here.
  applyToOrder: async () => {
    throw new Error("applyToOrder is not wired in this test");
  },
  identities: {
    supplierIdentities: () => scanRepo.supplierIdentities(),
    purchaseOrderPrefix: () => scanRepo.purchaseOrderPrefix(),
    knownSenderAddresses: () => scanRepo.knownSenderAddresses(),
  },
  company: systemService,
  articles: { getArticle: async () => null },
  settings,
  interpreters: fake.factory,
  audit,
  log: () => {},
});
let clock = new Date("2026-11-30T10:00:00Z");
const mail = createOrderConfirmationMailService({ repo, settings, confirmations: service, mailboxes: mailbox.factory, audit, now: () => clock, log: () => {} });
const alertsRepo = createAlertsRepository(db);
let userId: string;

const TRUNCATE = sql`TRUNCATE order_confirmation_mail_log, supplier_order_confirmations, purchase_order_rows, purchase_orders, supplier_contacts, suppliers, audit_log, users CASCADE`;

beforeAll(async () => {
  const user = await createAuthRepository(db).create({ email: `ocmail-${crypto.randomUUID()}@example.com`, passwordHash: "x", name: "Admin", role: "admin" });
  userId = user.id;
});
beforeEach(async () => {
  await db.execute(TRUNCATE);
  await db.delete(systemSettings).where(like(systemSettings.key, "invoice\\_scan\\_%"));
  mailbox.reset();
  const user = await createAuthRepository(db).create({ email: `ocmail-${crypto.randomUUID()}@example.com`, passwordHash: "x", name: "Admin", role: "admin" });
  userId = user.id;
});
afterAll(async () => {
  await db.execute(TRUNCATE);
  await db.delete(systemSettings).where(like(systemSettings.key, "invoice\\_scan\\_%"));
});

async function enableBox(over: Record<string, unknown> = {}) {
  await settings.update(
    {
      orderConfirmationMail: {
        mailEnabled: true,
        mailHost: "imap.navkund.example",
        mailPort: 993,
        mailTls: true,
        mailUser: "order@navkund.example",
        mailPassword: PASSWORD,
        mailIntervalMinutes: 5,
        ...over,
      },
    },
    userId
  );
}

async function run() {
  clock = new Date(clock.getTime() + 60 * 60_000);
  const result = await mail.runMailIfDue();
  await service.automaticAi([]);
  return result;
}

const confirmations = () => db.select().from(supplierOrderConfirmations).orderBy(asc(supplierOrderConfirmations.confirmationNumber));
const mailLog = () => db.select().from(orderConfirmationMailLog).orderBy(asc(orderConfirmationMailLog.runAt));

describe("the order confirmations' e-mail box", () => {
  it("is off until turned on, and keeps its settings apart from the invoice inbox's", async () => {
    expect(await run()).toBe("disabled");
    await enableBox();
    const view = await settings.view();
    expect(view.orderConfirmationMail).toMatchObject({ mailEnabled: true, mailUser: "order@navkund.example", mailPasswordSet: true, mailFolder: "INBOX" });
    expect(view.mailEnabled).toBe(false);
    expect(JSON.stringify(view)).not.toContain(PASSWORD);
    const [stored] = await db.select().from(systemSettings).where(eq(systemSettings.key, "invoice_scan_oc_mail_user"));
    expect(stored!.value).toBe("order@navkund.example");
  });

  it("reads a letter's PDF as an order confirmation matched to the order, logs it and moves the letter", async () => {
    const [supplier] = await db.insert(suppliers).values({ supplierNumber: "L-OCM", name: FAKE_SUPPLIER.name, orgNumber: FAKE_SUPPLIER.orgNumber, currency: "SEK" }).returning();
    const [order] = await db.insert(purchaseOrders).values({ orderNumber: "IO-7001", supplierId: supplier!.id, status: "sent" }).returning();
    await enableBox();
    const pdf = await orderConfirmationPdf({ ourOrder: "IO-7001", supplierOrder: "SO-55", delivery: "2026-12-15" });
    mailbox.deliver(await buildLetter({ subject: "Orderbekräftelse", attachments: [{ filename: "oe.pdf", content: pdf, contentType: "application/pdf" }] }));
    const result = await run();
    expect(result).toMatchObject({ letters: 1, error: null });
    const [row] = await confirmations();
    expect(row).toMatchObject({ source: "email", status: "interpreted", filename: "oe.pdf", emailSubject: "Orderbekräftelse" });
    expect((row!.result as { purchaseOrderId: { value: string } }).purchaseOrderId.value).toBe(order!.id);
    const [entry] = await mailLog();
    expect(entry).toMatchObject({ outcome: "imported", confirmationIds: [row!.id] });
    expect(entry!.detail).toBe(`oe.pdf → ${row!.confirmationNumber}`);
    expect(mailbox.state.processed).toHaveLength(1);

    // The same letter again (the move failed elsewhere): the key stops a second post.
    mailbox.deliver(await buildLetter({ subject: "Orderbekräftelse", messageId: row!.emailMessageId, attachments: [{ filename: "oe.pdf", content: pdf, contentType: "application/pdf" }] }));
    await run();
    expect(await confirmations()).toHaveLength(1);
    expect((await mailLog()).at(-1)!.outcome).toBe("duplicate");
  });

  it("refuses the saved password for another server, and tests the connection with the box's own settings", async () => {
    await enableBox();
    await expect(settings.update({ orderConfirmationMail: { mailHost: "imap.annan.example" } }, userId)).rejects.toMatchObject({ name: "InvoiceScanMailPasswordRequiredError" });
    const tested = await mail.testMail({});
    expect(tested).toMatchObject({ ok: true });
    expect(mailbox.configs.at(-1)).toMatchObject({ user: "order@navkund.example", host: "imap.navkund.example" });
  });

  it("records a failed run for the alert, and a successful one clears it", async () => {
    await enableBox({ mailPassword: PASSWORD });
    mailbox.state.connectError = new InvoiceMailboxError("auth", null);
    await run();
    const failed = await alertsRepo.invoiceScanMailState("invoice_scan_oc_mail");
    expect(failed).toMatchObject({ enabled: true });
    expect(failed.lastError).toMatch(/\S/);
    expect((await alertsRepo.invoiceScanMailState()).lastError).toBeNull();
    mailbox.state.connectError = null;
    await run();
    expect((await alertsRepo.invoiceScanMailState("invoice_scan_oc_mail")).lastError).toBeNull();
  });
});
