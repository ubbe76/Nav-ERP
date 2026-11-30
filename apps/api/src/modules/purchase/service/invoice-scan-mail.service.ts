import type { ListInvoiceScanMailLogQuery, TestInvoiceScanMailInput } from "@navet/shared";
import type { AuditWriter } from "../../system/repository/audit.repository.js";
import type { InvoiceScanRepository } from "../repository/invoice-scan.repository.js";
import type { InvoiceScanService } from "./invoice-scan.service.js";
import type { InvoiceScanSettingsService } from "./invoice-scan-settings.service.js";
import { imapflowMailboxFactory } from "./invoice-scan/imapflow-mailbox.js";
import type { InvoiceMailboxFactory } from "./invoice-scan/invoice-mailbox.js";
import { createMailInboxJob } from "./invoice-scan/mail-inbox-job.js";

// Fakturaskanning — the e-mail box (spec §4): the job `invoice_scan_mail`
// runs from server.ts's job list only (never from buildApp), under the lease
// invoice_scan_mail_lease_until, every invoice_scan_mail_interval_minutes
// while the box is turned on. The job itself is the shared
// invoice-scan/mail-inbox-job.ts (also the order confirmations' box); this
// file is the inbox's target: scans, the inbox's mail log and lease, the
// rules then automatic AI (avsändarregeln inside automaticAi). A failure of
// the mailbox raises the alert invoice_scan_mail_failed.

export {
  InvoiceScanMailTestFailedError,
  isMailDue,
  MAIL_LEASE_MS,
  MAIL_MAX_LETTERS,
  MAIL_MAX_MESSAGE_BYTES,
  MAIL_RUN_BUDGET_MS,
  type MailRunResult,
} from "./invoice-scan/mail-inbox-job.js";

export function createInvoiceScanMailService(deps: {
  repo: InvoiceScanRepository;
  settings: Pick<InvoiceScanSettingsService, "read">;
  scans: Pick<InvoiceScanService, "interpretReceived" | "automaticAi">;
  // The mailbox (imapflow by default, a fake in tests).
  mailboxes?: InvoiceMailboxFactory;
  audit?: AuditWriter;
  now?: () => Date;
  log?: (msg: string, extra?: unknown) => void;
}) {
  const { repo, settings, scans } = deps;
  const job = createMailInboxJob({
    target: {
      entityType: "invoice_scan",
      logName: "invoice scan mail",
      duplicateText: "fanns redan i inkorgen",
      settings: () => settings.read(),
      transaction: (fn) => repo.transaction(fn),
      async insertInTx(tx, input) {
        const outcome = await repo.insertScanInTx(tx, { source: "email", uploadedBy: null, ...input, email: { ...input.email } });
        if (outcome.ok) {
          const { scan } = outcome;
          return { ok: true, post: { id: scan.id, number: scan.scanNumber, filename: scan.filename, sizeBytes: scan.sizeBytes, sha256: scan.sha256 } };
        }
        return { ok: false, reason: outcome.reason, existing: { number: outcome.existing.scanNumber } };
      },
      insertLogInTx: (tx, { ids, ...row }) => repo.insertMailLogInTx(tx, { ...row, scanIds: ids }),
      listLog: (limit) => repo.listMailLog(limit),
      lease: {
        claim: (now, ttlMs) => repo.claimMailLease(now, ttlMs),
        renew: (until, next) => repo.renewMailLease(until, next),
        release: (until) => repo.releaseMailLease(until),
        stamp: (at, error) => repo.stampMailRun(at, error),
      },
      async afterImport(ids, mail) {
        await scans.interpretReceived(ids);
        // Queued one scan at a time in this process; the run does not wait.
        void scans.automaticAi(ids, mail);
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

export type InvoiceScanMailService = ReturnType<typeof createInvoiceScanMailService>;

// app.ts decorates the Fastify instance so server.ts can hand the job to the
// scheduler without rebuilding the dependency graph.
declare module "fastify" {
  interface FastifyInstance {
    invoiceScanMail: InvoiceScanMailService;
  }
}
