import { createHash } from "node:crypto";
import type { InvoiceScanMailOutcome, TestInvoiceScanMailInput } from "@navet/shared";
import { sameMailFolder } from "@navet/shared";
import type { Tx } from "@navet/db";
import type { AuditWriter } from "../../../system/repository/audit.repository.js";
import type { MailJobState } from "../../repository/mail-job-state.js";
import {
  InvoiceMailboxError,
  mailboxErrorText,
  type InvoiceMailbox,
  type InvoiceMailboxConfig,
  type InvoiceMailboxErrorKind,
  type InvoiceMailboxFactory,
  type MailboxMessageRef,
} from "./invoice-mailbox.js";
import { parseInvoiceMail, type ParsedInvoiceMail } from "./mail-mime.js";
import { authenticatedDomains } from "./sender-rule.js";
import { InvoiceScanMailFoldersEqualError, InvoiceScanMailPasswordRequiredError, savedPasswordApplies } from "../invoice-scan-settings.service.js";
import { MAIL_SKIP_TEXTS, mailOutcome, messageIdKey, selectMailAttachments, syntheticMessageId } from "./mail-selection.js";

// An e-mail box read into an inbox — the ONE job behind the invoice inbox's
// box (spec 2026-10-26 §4) and the order confirmations' own box (spec
// 2026-11-30, step 4); each passes its target (where a letter's
// attachments go, its log, its lease, what runs after the import). Per
// letter, in an order that makes the job idempotent without a transaction
// over the network:
//   1. fetch the letter (IMAP, outside any transaction),
//   2. choose the attachments (mail-selection.ts),
//   3. ONE transaction: each chosen attachment as a post (ON CONFLICT on the
//      (Message-ID, attachment index) key; a live duplicate on sha256 is
//      skipped) and the letter's row in the log,
//   4. move the letter to the processed folder — when that fails the letter
//      is read again next run and the key stops a second post,
//   5. the target's afterImport (the rules, then automatic AI) on the new
//      posts, never in a transaction.
// A failure of the mailbox itself goes to the job's last error as Swedish
// text (never err.message); the next run tries again. The password is never
// logged.

export const MAIL_LEASE_MS = 10 * 60_000;
// A run stops taking new letters after this long (the lease is renewed after
// every letter, but a run never goes on for ever); the next run takes the
// rest.
export const MAIL_RUN_BUDGET_MS = 8 * 60_000;
// Letters per run; the rest wait for the next run.
export const MAIL_MAX_LETTERS = 50;
// A letter larger than this is not fetched at all (20 MB attachments, base64
// and a few of them): logged as too_large and moved.
export const MAIL_MAX_MESSAGE_BYTES = 60 * 1024 * 1024;

// The scheduler ticks every minute; a small margin keeps a run from slipping
// a whole tick per round.
export function isMailDue(lastRunAt: Date | null, intervalMinutes: number, now: Date): boolean {
  if (lastRunAt === null) return true;
  const intervalMs = intervalMinutes * 60_000;
  const margin = Math.min(30_000, intervalMs / 2);
  return now.getTime() - lastRunAt.getTime() >= intervalMs - margin;
}

// Testa anslutning (e-postlådan) failed — the message is the Swedish text the
// page shows. 409.
export class InvoiceScanMailTestFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvoiceScanMailTestFailedError";
  }
}

// The kinds that mean the connection itself is gone: the run stops.
const FATAL_KINDS = new Set<InvoiceMailboxErrorKind>(["connection", "timeout", "tls", "auth", "not_configured"]);

function asMailboxError(err: unknown): InvoiceMailboxError {
  return err instanceof InvoiceMailboxError ? err : new InvoiceMailboxError("unexpected", (err as Error)?.name ?? null);
}

// A box's saved settings, as both boxes read them.
export interface MailboxSettings {
  mailEnabled: boolean;
  mailHost: string | null;
  mailPort: number;
  mailTls: boolean;
  mailUser: string | null;
  mailPassword: string | null;
  mailFolder: string;
  mailProcessedFolder: string;
  mailIntervalMinutes: number;
  mailLastRunAt: Date | null;
}

export function mailboxConfig(s: Omit<MailboxSettings, "mailEnabled" | "mailIntervalMinutes" | "mailLastRunAt">): InvoiceMailboxConfig | null {
  if (!s.mailHost || !s.mailUser || !s.mailPassword) return null;
  return {
    host: s.mailHost,
    port: s.mailPort,
    tls: s.mailTls,
    user: s.mailUser,
    password: s.mailPassword,
    folder: s.mailFolder,
    processedFolder: s.mailProcessedFolder,
  };
}

const LETTER_TEXTS = {
  noAttachments: "Brevet har inga bilagor",
  unreadable: "Brevet kunde inte läsas (felaktigt format)",
  fetchFailed: "Brevet kunde inte hämtas från e-postservern",
  tooLargeLetter: "Brevet är större än 60 MB och lästes inte",
};

export interface MailRunResult {
  letters: number;
  // The posts created by this run.
  scanIds: string[];
  // Letters that could not be moved to the processed folder.
  moveFailed: number;
  // Letters that could not be fetched (they stay in the folder).
  fetchFailed: number;
  // The run stopped before the list was done: the time budget ran out or
  // the lease was lost. The next run takes the rest.
  stoppedEarly: boolean;
}

const emptyRun = (): MailRunResult => ({ letters: 0, scanIds: [], moveFailed: 0, fetchFailed: 0, stoppedEarly: false });

// What a letter's attachment becomes, as the target stores it.
export interface MailPost {
  id: string;
  number: string;
  filename: string;
  sizeBytes: number;
  sha256: string;
}

export interface MailAttachmentInput {
  filename: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  data: Buffer;
  email: { messageId: string; attachmentIndex: number; from: string | null; subject: string | null; receivedAt: Date | null };
}

export interface MailLogRow {
  messageId: string | null;
  emailFrom: string | null;
  emailSubject: string | null;
  receivedAt: Date | null;
  outcome: InvoiceScanMailOutcome;
  detail: string | null;
  ids: string[];
}

export interface MailInboxTarget<Post extends MailPost> {
  // The audit entity of a received post ("invoice_scan", "order_confirmation").
  entityType: string;
  // The server log's prefix ("invoice scan mail").
  logName: string;
  // "fanns redan i inkorgen" — a live post with the same file.
  duplicateText: string;
  settings(): Promise<MailboxSettings>;
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  insertInTx(tx: Tx, input: MailAttachmentInput): Promise<{ ok: true; post: Post } | { ok: false; reason: "already_imported" | "duplicate"; existing: { number: string } }>;
  insertLogInTx(tx: Tx, row: MailLogRow): Promise<void>;
  listLog(limit: number): Promise<unknown[]>;
  lease: MailJobState;
  // The new posts: the rules, then automatic AI (queued, not awaited by the
  // run) with the letter's authenticated domains for avsändarregeln.
  afterImport(ids: string[], mail: { authenticatedDomains: string[] }): Promise<void>;
}

export function createMailInboxJob<Post extends MailPost>(deps: {
  target: MailInboxTarget<Post>;
  // The mailbox (imapflow by default, a fake in tests).
  mailboxes: InvoiceMailboxFactory;
  audit?: AuditWriter;
  now?: () => Date;
  log?: (msg: string, extra?: unknown) => void;
}) {
  const { target, mailboxes } = deps;
  const audit = deps.audit ?? { log: async () => {} };
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? ((msg: string, extra?: unknown) => console.error(msg, extra));

  async function writeLog(row: Omit<MailLogRow, "ids">) {
    await target.transaction((tx) => target.insertLogInTx(tx, { ...row, ids: [] }));
  }

  // Step 3: the letter's posts and its log row in ONE transaction.
  async function importLetter(mail: ParsedInvoiceMail): Promise<Post[]> {
    const selection = selectMailAttachments(mail.attachments);
    const messageId = mail.messageId
      ? messageIdKey(mail.messageId)
      : syntheticMessageId({ from: mail.from, date: mail.date, subject: mail.subject, attachments: mail.attachments.map((a) => a.content) });
    return target.transaction(async (tx) => {
      const created: Post[] = [];
      let duplicates = 0;
      const lines: { index: number; text: string }[] = [];
      for (const attachment of selection.selected) {
        const sha256 = createHash("sha256").update(attachment.content).digest("hex");
        const outcome = await target.insertInTx(tx, {
          filename: attachment.filename,
          contentType: attachment.contentType,
          sizeBytes: attachment.content.length,
          sha256,
          data: attachment.content,
          email: { messageId, attachmentIndex: attachment.index, from: mail.from, subject: mail.subject, receivedAt: mail.date },
        });
        if (outcome.ok) {
          created.push(outcome.post);
          lines.push({ index: attachment.index, text: `${attachment.filename} → ${outcome.post.number}` });
        } else {
          duplicates++;
          const text =
            outcome.reason === "already_imported"
              ? `${attachment.filename} är redan inläst (${outcome.existing.number})`
              : `${attachment.filename} ${target.duplicateText} (${outcome.existing.number})`;
          lines.push({ index: attachment.index, text });
        }
      }
      for (const skipped of selection.skipped) {
        lines.push({ index: skipped.index, text: `${skipped.filename}: ${MAIL_SKIP_TEXTS[skipped.reason]}` });
      }
      lines.sort((a, b) => a.index - b.index);
      await target.insertLogInTx(tx, {
        messageId,
        emailFrom: mail.from,
        emailSubject: mail.subject,
        receivedAt: mail.date,
        outcome: mailOutcome({ created: created.length, duplicates, skipped: selection.skipped }),
        detail: lines.length > 0 ? lines.map((l) => l.text).join("; ") : LETTER_TEXTS.noAttachments,
        ids: created.map((s) => s.id),
      });
      return created;
    });
  }

  // Step 4. false when the letter stays (read again next run); a lost
  // connection stops the run.
  async function move(mailbox: InvoiceMailbox, uid: number): Promise<boolean> {
    try {
      await mailbox.moveToProcessed(uid);
      return true;
    } catch (err) {
      const e = asMailboxError(err);
      if (FATAL_KINDS.has(e.kind)) throw e;
      log(`${target.logName}: could not move a letter`, { uid, kind: e.kind, detail: e.detail });
      return false;
    }
  }

  // One letter, steps 1–5.
  async function processLetter(mailbox: InvoiceMailbox, ref: MailboxMessageRef): Promise<{ created: Post[]; moved: boolean; fetchFailed?: boolean }> {
    const blank = { messageId: null, emailFrom: null, emailSubject: null, receivedAt: null };
    if (ref.size !== null && ref.size > MAIL_MAX_MESSAGE_BYTES) {
      await writeLog({ ...blank, outcome: "too_large", detail: LETTER_TEXTS.tooLargeLetter });
      return { created: [], moved: await move(mailbox, ref.uid) };
    }

    let source: Buffer;
    try {
      source = await mailbox.fetch(ref.uid);
    } catch (err) {
      const e = asMailboxError(err);
      if (FATAL_KINDS.has(e.kind)) throw e;
      log(`${target.logName}: could not fetch a letter`, { uid: ref.uid, kind: e.kind, detail: e.detail });
      await writeLog({ ...blank, outcome: "error", detail: LETTER_TEXTS.fetchFailed });
      return { created: [], moved: false, fetchFailed: true };
    }

    let mail: ParsedInvoiceMail;
    try {
      mail = await parseInvoiceMail(source);
    } catch (err) {
      log(`${target.logName}: could not parse a letter`, { uid: ref.uid, error: (err as Error)?.name });
      await writeLog({ ...blank, outcome: "error", detail: LETTER_TEXTS.unreadable });
      return { created: [], moved: await move(mailbox, ref.uid) };
    }

    const created = await importLetter(mail);
    for (const post of created) {
      await audit.log({
        entityType: target.entityType,
        entityId: post.number,
        action: "received",
        detail: { source: "email", filename: post.filename, sizeBytes: post.sizeBytes, sha256: post.sha256, from: mail.from, subject: mail.subject },
        userId: null,
      });
    }
    const moved = await move(mailbox, ref.uid);
    if (created.length > 0) {
      // Avsändarregeln reads the receiving server's verdict on the From
      // domain (the topmost Authentication-Results).
      await target.afterImport(
        created.map((s) => s.id),
        { authenticatedDomains: authenticatedDomains(mail.authenticationResults) }
      );
    }
    return { created, moved };
  }

  // `lease` (the scheduler's run): renewed after every letter while it is
  // still ours; a lost lease or the spent time budget stops the run.
  async function runMail(config: InvoiceMailboxConfig, lease?: { until: string }): Promise<MailRunResult> {
    const mailbox = mailboxes(config);
    const result = emptyRun();
    const started = now().getTime();
    try {
      await mailbox.connect();
      const refs = await mailbox.listUnprocessed(MAIL_MAX_LETTERS);
      for (const [i, ref] of refs.entries()) {
        const letter = await processLetter(mailbox, ref);
        result.letters++;
        result.scanIds.push(...letter.created.map((s) => s.id));
        if (letter.fetchFailed) result.fetchFailed++;
        else if (!letter.moved) result.moveFailed++;
        if (i === refs.length - 1) break;
        const at = now();
        if (at.getTime() - started >= MAIL_RUN_BUDGET_MS) {
          result.stoppedEarly = true;
          break;
        }
        if (lease) {
          const renewed = await target.lease.renew(lease.until, new Date(at.getTime() + MAIL_LEASE_MS));
          if (!renewed) {
            log(`${target.logName}: lease lost, the run stops`, { letters: result.letters });
            result.stoppedEarly = true;
            break;
          }
          lease.until = renewed;
        }
      }
      return result;
    } finally {
      await mailbox.close().catch(() => {});
    }
  }

  // The scheduler's entry point. The run stamp is written AFTER the run
  // (also after a failure, so the interval holds); an API that dies mid-run
  // lets the lease expire and the next tick runs again.
  async function runMailIfDue(): Promise<"disabled" | "not-due" | "busy" | (MailRunResult & { error: string | null })> {
    const s = await target.settings();
    if (!s.mailEnabled) return "disabled";
    const at = now();
    if (!isMailDue(s.mailLastRunAt, s.mailIntervalMinutes, at)) return "not-due";
    const claimed = await target.lease.claim(at, MAIL_LEASE_MS);
    if (!claimed) return "busy";
    const lease = { until: claimed };
    try {
      const config = mailboxConfig(s);
      let result = emptyRun();
      let error: string | null = null;
      if (!config) {
        error = mailboxErrorText("not_configured");
      } else {
        try {
          result = await runMail(config, lease);
          const problems: string[] = [];
          if (result.moveFailed > 0) problems.push(mailboxErrorText("move_failed", config));
          if (result.fetchFailed > 0) problems.push(mailboxErrorText("fetch_failed", config));
          error = problems.length > 0 ? problems.join("; ") : null;
        } catch (err) {
          const e = asMailboxError(err);
          // Never err.message: it may carry the server's answer.
          log(`${target.logName}: run failed`, { kind: e.kind, detail: e.detail });
          error = mailboxErrorText(e.kind, config, e.reason);
        }
      }
      await target.lease.stamp(at, error);
      return { ...result, error };
    } finally {
      // Owner-checked: releases only the lease this run (still) holds.
      await target.lease.release(lease.until);
    }
  }

  return {
    runMail,
    runMailIfDue,

    // Testa anslutning: logs in with the form's fields (each omitted one is
    // the saved value), checks the folder, counts its unseen letters and
    // whether the processed folder exists. Saves nothing, creates nothing.
    async testMail(input: TestInvoiceScanMailInput = {}) {
      const saved = await target.settings();
      const pick = <T>(value: T | undefined, fallback: T) => (value === undefined ? fallback : value);
      const blankToNull = (v: string | null) => (v && v.trim() !== "" ? v.trim() : null);
      const mailHost = blankToNull(pick(input.mailHost, saved.mailHost));
      const mailUser = blankToNull(pick(input.mailUser, saved.mailUser));
      const typed = input.mailPassword && input.mailPassword !== "" ? input.mailPassword : null;
      // The saved password only goes to the saved server and user.
      if (typed === null && saved.mailPassword !== null && mailHost !== null && mailUser !== null && !savedPasswordApplies(saved, { mailHost, mailUser })) {
        throw new InvoiceScanMailPasswordRequiredError();
      }
      const mailFolder = pick(input.mailFolder, saved.mailFolder);
      const mailProcessedFolder = pick(input.mailProcessedFolder, saved.mailProcessedFolder);
      if (sameMailFolder(mailFolder, mailProcessedFolder)) throw new InvoiceScanMailFoldersEqualError();
      const config = mailboxConfig({
        mailHost,
        mailPort: pick(input.mailPort, saved.mailPort),
        mailTls: pick(input.mailTls, saved.mailTls),
        mailUser,
        mailPassword: typed ?? saved.mailPassword,
        mailFolder,
        mailProcessedFolder,
      });
      if (!config) throw new InvoiceScanMailTestFailedError(mailboxErrorText("not_configured"));
      try {
        const inspected = await mailboxes(config).inspect();
        return { ok: true as const, unseen: inspected.unseen, processedFolderExists: inspected.processedFolderExists };
      } catch (err) {
        const e = asMailboxError(err);
        log(`${target.logName}: connection test failed`, { kind: e.kind, detail: e.detail });
        throw new InvoiceScanMailTestFailedError(mailboxErrorText(e.kind, config, e.reason));
      }
    },

    // Senast lästa brev.
    async mailLog(query: { limit: number }) {
      return { rows: await target.listLog(query.limit) };
    },
  };
}

export type MailInboxJob = ReturnType<typeof createMailInboxJob>;
