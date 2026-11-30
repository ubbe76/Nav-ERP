import type { ListInvoiceScanMailLogQuery, TestInvoiceScanMailInput } from "@navet/shared";
import type { AuditWriter } from "../../system/repository/audit.repository.js";
import type { OrderConfirmationRepository } from "../repository/order-confirmation.repository.js";
import type { InvoiceScanSettingsService } from "./invoice-scan-settings.service.js";
import type { OrderConfirmationService } from "./order-confirmation.service.js";
import { imapflowMailboxFactory } from "./invoice-scan/imapflow-mailbox.js";
import type { InvoiceMailboxFactory } from "./invoice-scan/invoice-mailbox.js";
import { createMailInboxJob } from "./invoice-scan/mail-inbox-job.js";

// Ordererkännanden — their own e-mail box (step 4 of the spec): the job
// `order_confirmation_mail` (server.ts's job list, never buildApp) is the
// shared invoice-scan/mail-inbox-job.ts with the confirmations as target —
// supplier_order_confirmations with source email, order_confirmation_mail_log,
// the lease invoice_scan_oc_mail_lease_until, the rules then automatic AI
// (avsändarregeln). Its settings are the nested orderConfirmationMail of
// System → Fakturaskanning; a failure raises order_confirmation_mail_failed.

export function createOrderConfirmationMailService(deps: {
  repo: OrderConfirmationRepository;
  settings: Pick<InvoiceScanSettingsService, "read">;
  confirmations: Pick<OrderConfirmationService, "interpretReceived" | "automaticAi">;
  mailboxes?: InvoiceMailboxFactory;
  audit?: AuditWriter;
  now?: () => Date;
  log?: (msg: string, extra?: unknown) => void;
}) {
  const { repo, settings, confirmations } = deps;
  const job = createMailInboxJob({
    target: {
      entityType: "order_confirmation",
      logName: "order confirmation mail",
      duplicateText: "fanns redan bland ordererkännandena",
      settings: async () => (await settings.read()).orderConfirmationMail,
      transaction: (fn) => repo.transaction(fn),
      async insertInTx(tx, input) {
        const outcome = await repo.insertInTx(tx, { source: "email", purchaseOrderId: null, uploadedBy: null, ...input });
        if (outcome.ok) {
          const c = outcome.confirmation;
          return { ok: true, post: { id: c.id, number: c.confirmationNumber, filename: c.filename, sizeBytes: c.sizeBytes, sha256: c.sha256 } };
        }
        return { ok: false, reason: outcome.reason, existing: { number: outcome.existing.confirmationNumber } };
      },
      insertLogInTx: (tx, { ids, ...row }) => repo.insertMailLogInTx(tx, { ...row, confirmationIds: ids }),
      listLog: (limit) => repo.listMailLog(limit),
      lease: repo.mailJob,
      async afterImport(ids, mail) {
        await confirmations.interpretReceived(ids);
        // Queued one at a time in this process; the run does not wait.
        void confirmations.automaticAi(ids, mail);
      },
    },
    mailboxes: deps.mailboxes ?? imapflowMailboxFactory,
    audit: deps.audit,
    now: deps.now,
    log: deps.log,
  });
  return {
    runMail: job.runMail,
    runMailIfDue: job.runMailIfDue,
    testMail: (input: TestInvoiceScanMailInput = {}) => job.testMail(input),
    mailLog: (query: ListInvoiceScanMailLogQuery) => job.mailLog(query),
  };
}

export type OrderConfirmationMailService = ReturnType<typeof createOrderConfirmationMailService>;

declare module "fastify" {
  interface FastifyInstance {
    orderConfirmationMail: OrderConfirmationMailService;
  }
}
