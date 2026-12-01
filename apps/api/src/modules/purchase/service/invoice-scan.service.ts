import { createHash } from "node:crypto";
import {
  emptyInvoiceScanResult,
  emptyScanField,
  INVOICE_SCAN_FILE_TYPES,
  invoiceScanResultSchema,
  isUncertain,
  rulesSufficient,
  type CreateSupplierInvoiceInput,
  type InvoiceScanEngine,
  type InvoiceScanResult,
  type InvoiceScanStatus,
  type ListInvoiceScansQuery,
} from "@navet/shared";
import type { AuditWriter } from "../../system/repository/audit.repository.js";
import { stockholmToday } from "../../system/service/delivery-days.js";
import type { ExistingScan, InvoiceScanRepository, InvoiceScanRow } from "../repository/invoice-scan.repository.js";
import { InvalidStatusTransitionError } from "./purchase.service.js";
import type { SupplierInvoiceService } from "./supplier-invoice.service.js";
import type { InvoiceScanSettingsService } from "./invoice-scan-settings.service.js";
import { canPerform, type InvoiceScanAction } from "./invoice-scan/invoice-scan-status.js";
import { allLines, extractPdfText, hasTextLayer, PDF_MAX_PAGES, PdfUnreadableError, type PdfText, type PdfTextLine } from "./invoice-scan/pdf-text.js";
import { interpretRules, learnLabels, matchSupplier, type CompanyIdentity, type FinalValues, type HintLabel } from "./invoice-scan/rules-interpreter.js";
import { matchInvoiceRows, matchPurchaseOrder, purchaseOrderTokens } from "./invoice-scan/po-matching.js";
import { matchRowArticles, rowArticleKeys } from "./invoice-scan/row-articles.js";
import { AI_IMAGE_MAX_BASE64_CHARS, AI_PDF_MAX_PAGES, aiInvoiceFieldsSchema, base64Length } from "./invoice-scan/ai-fields.js";
import { interpretAiAnswer } from "./invoice-scan/ai-postprocess.js";
import { claudeInterpreterFactory } from "./invoice-scan/claude-interpreter.js";
import {
  AI_ERROR_TEXTS,
  AI_TEXTS,
  InvoiceInterpreterError,
  type InvoiceInterpreterFactory,
  type InvoiceInterpreterFile,
} from "./invoice-scan/invoice-interpreter.js";
import { senderAllowsAutomaticAi } from "./invoice-scan/sender-rule.js";
import { hasSignature } from "./invoice-scan/file-signature.js";
import { interpretEInvoice } from "./invoice-scan/einvoice-result.js";
import type { EInvoiceImportInput, EInvoiceImportOutcome, EInvoiceOriginalReader } from "./invoice-scan/einvoice-original.js";
import { RECEIVE_ATTACHMENT_MAX_BYTES_TEXT } from "./invoice-scan/einvoice-texts.js";

// Fakturaskanning — the Fakturainkorg (spec §2–§5). Files come in, the rules
// interpret them to a proposal, a person reviews and creates the supplier
// invoice DRAFT (Skapa leverantörsfaktura). Never automatic bookkeeping,
// never automatic attest. The status whitelist is invoice-scan-status.ts.

export class InvoiceScanNotFoundError extends Error {
  constructor(id: string) {
    super(`Invoice scan ${id} not found`);
    this.name = "InvoiceScanNotFoundError";
  }
}

// The same file is already in the inbox (not rejected). 409 with the
// existing scan.
export class InvoiceScanDuplicateError extends Error {
  constructor(public existing: ExistingScan) {
    super(`The file is already in the invoice inbox as ${existing.scanNumber}`);
    this.name = "InvoiceScanDuplicateError";
  }
}

// Tolka med AI without a configured AI interpretation (läge Av, or no API
// key). 409.
export class InvoiceScanAiNotConfiguredError extends Error {
  constructor() {
    super("AI-tolkning är inte inställd — välj läge och ange API-nyckel under System → Fakturaskanning");
    this.name = "InvoiceScanAiNotConfiguredError";
  }
}

// Tolka med AI while another AI call on the same scan is running (the
// reservation in ai_started_at). 409.
export class InvoiceScanBusyError extends Error {
  constructor() {
    super("En AI-tolkning av filen pågår redan");
    this.name = "InvoiceScanBusyError";
  }
}

// Tolka med AI on an e-invoice post: the document is structured data, the
// AI has nothing to add (and must never override it). 409.
export class InvoiceScanEinvoiceNoAiError extends Error {
  constructor() {
    super("En e-faktura tolkas ur sitt XML-original — Tolka med AI gäller inte");
    this.name = "InvoiceScanEinvoiceNoAiError";
  }
}

// The scan did not come as an e-invoice (no original XML). 404.
export class InvoiceScanEinvoiceOriginalNotFoundError extends Error {
  constructor(id: string) {
    super(`Invoice scan ${id} has no e-invoice original`);
    this.name = "InvoiceScanEinvoiceOriginalNotFoundError";
  }
}

// What a CompanyInfoRow must carry (System → Företagsuppgifter).
export interface InvoiceScanCompanyReader {
  getCompanyInfo(): Promise<{
    name: string;
    orgNumber: string | null;
    vatNumber: string | null;
    bankgiro: string | null;
    plusgiro: string | null;
    iban: string | null;
    postalCode: string | null;
  } | null>;
}

export interface UploadedFile {
  filename: string;
  contentType: string;
  data: Buffer;
  // fastify-multipart truncates at the size limit instead of throwing.
  truncated: boolean;
}

// Dagens tak: at most this many automatic AI calls per Stockholm day (the
// counter in system_settings); above it a scan waits for Tolka med AI.
export const AI_AUTOMATIC_DAILY_MAX = 100;
export const AI_DAILY_CAP_TEXT = "Dagens tak för automatisk AI-tolkning är nått — tryck Tolka med AI";

// What the e-mail job knows about the letter a scan came in: the From
// domains the receiving server authenticated (avsändarregeln).
export interface AutomaticAiMailContext {
  authenticatedDomains: string[];
}

const TEXTS = {
  einvoiceUnreadable: "E-fakturans original kunde inte läsas — öppna XML:en",
  unreadable: "PDF:en gick inte att läsa",
  noTextLayer: "PDF:en saknar textlager (skannad) — den kan tolkas med AI, annars fyll i fälten för hand",
  image: "Bilder tolkas inte lokalt — tolka med AI eller fyll i fälten för hand",
  tooLarge: "Filen är för stor — max 20 MB",
  empty: "Filen är tom",
  wrongType: "Filtypen stöds inte — ladda upp PDF, JPEG eller PNG",
  notMatchingType: "Filens innehåll är inte en PDF, JPEG eller PNG",
};

// The stored jsonb, validated on read. An unknown version (or anything that
// does not parse) is reported as no result — Tolka igen gives a new one.
function parseResult(raw: unknown): InvoiceScanResult | null {
  if (raw === null || raw === undefined) return null;
  const parsed = invoiceScanResultSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function createInvoiceScanService(deps: {
  repo: InvoiceScanRepository;
  supplierInvoices: Pick<SupplierInvoiceService, "prepareCreate" | "createInTx" | "auditCreated" | "getInvoice">;
  company: InvoiceScanCompanyReader;
  settings: Pick<InvoiceScanSettingsService, "read">;
  audit?: AuditWriter;
  // Stockholm day (date plausibility); the tests pin it.
  today?: () => string;
  // The PDF text extraction; the tests may inject a failing one.
  extractText?: (data: Buffer) => Promise<PdfText>;
  // The AI interpretation (spec §3.5): Claude by default, a fake in tests.
  interpreters?: InvoiceInterpreterFactory;
  // E-faktura: the received original behind a scan with source einvoice
  // (the einvoice module implements it; bound late in app.ts).
  einvoiceOriginals?: EInvoiceOriginalReader;
  log?: (msg: string, extra?: unknown) => void;
}) {
  const { repo, supplierInvoices, company, settings } = deps;
  const einvoiceOriginals: EInvoiceOriginalReader = deps.einvoiceOriginals ?? {
    infoForScan: async () => null,
    forScan: async () => null,
    originalXml: async () => null,
    attachment: async () => null,
  };
  const audit = deps.audit ?? { log: async () => {} };
  const today = deps.today ?? stockholmToday;
  const extract = deps.extractText ?? ((data: Buffer) => extractPdfText(data));
  const log = deps.log ?? ((msg: string, extra?: unknown) => console.error(msg, extra));
  const interpreters = deps.interpreters ?? claudeInterpreterFactory;
  // Automatic AI runs one scan at a time in this process (spec §3.4).
  let automaticQueue: Promise<void> = Promise.resolve();

  function assertAllowed(action: InvoiceScanAction, status: InvoiceScanStatus) {
    if (!canPerform(action, status)) {
      throw new InvalidStatusTransitionError(`Cannot ${action} an invoice scan in status "${status}"`);
    }
  }

  async function companyIdentity(): Promise<CompanyIdentity> {
    const info = await company.getCompanyInfo();
    return {
      name: info?.name ?? null,
      orgNumber: info?.orgNumber ?? null,
      vatNumber: info?.vatNumber ?? null,
      bankgiro: info?.bankgiro ?? null,
      plusgiro: info?.plusgiro ?? null,
      iban: info?.iban ?? null,
      postalCode: info?.postalCode ?? null,
    };
  }

  // The local post-processing every interpretation goes through (the rules,
  // the AI's answer, an e-invoice): the duplicate check, with Matcha mot
  // inköpsorder the purchase order and its rows, then the articles of the
  // rows no order row gave one (row-articles.ts) — with the setting off too.
  async function postProcess(result: InvoiceScanResult, lines: PdfTextLine[]): Promise<InvoiceScanResult> {
    const supplierId = result.supplier.matchedSupplierId;
    if (supplierId && result.invoiceNumber.value) {
      const existing = await repo.findSupplierInvoiceByNumber(supplierId, result.invoiceNumber.value);
      if (existing) {
        result.duplicateOf = { supplierInvoiceId: existing.id, registrationNumber: existing.registrationNumber };
        result.checks.push(`Leverantören har redan en faktura med fakturanummer ${result.invoiceNumber.value} (${existing.registrationNumber})`);
      }
    }
    const { poMatching } = await settings.read();
    if (!poMatching) {
      // Inställningen av: no purchase order fields and no order rows. An
      // article the document itself names (an e-invoice's buyer item
      // number) stays.
      result.purchaseOrderReference = emptyScanField();
      result.purchaseOrderId = emptyScanField();
      result.rows = result.rows.map((row) => ({ ...row, purchaseOrderRowId: null }));
    } else if (supplierId) {
      const [orders, prefix] = await Promise.all([repo.receivedPurchaseOrders(supplierId), repo.purchaseOrderPrefix()]);
      const match = matchPurchaseOrder({
        reference: result.purchaseOrderReference.value,
        tokens: purchaseOrderTokens(lines.map((l) => l.text), prefix),
        orders,
        prefix,
      });
      if (match) {
        result.purchaseOrderId = { value: match.purchaseOrderId, confidence: match.confidence, source: "rules" };
        if (result.rows.length > 0) {
          result.rows = matchInvoiceRows(result.rows, await repo.purchaseOrderRowsForMatch(match.purchaseOrderId, supplierId));
        }
      }
    }
    const keys = rowArticleKeys(result.rows);
    if (keys.supplierNumbers.length > 0 || keys.words.length > 0) {
      const { catalog, register } = await repo.rowArticleCandidates(supplierId, keys.supplierNumbers, keys.words);
      result.rows = matchRowArticles(result.rows, catalog, register);
    }
    return result;
  }

  async function rulesResult(text: PdfText): Promise<InvoiceScanResult> {
    const lines = allLines(text);
    const [companyId, suppliers] = await Promise.all([companyIdentity(), repo.supplierIdentities()]);
    const match = matchSupplier(lines, companyId, suppliers);
    const hints: HintLabel[] = match.matchedSupplierId ? await repo.hintsFor(match.matchedSupplierId) : [];
    const result = interpretRules({ lines, company: companyId, suppliers, hints, today: today(), match });
    return postProcess(result, lines);
  }

  // The rules on one scan, outside any transaction. A PDF pdfjs cannot read
  // leaves the scan where it was with the check; never throws for the file's
  // sake. null when the scan is gone or no longer pending (a concurrent
  // Avvisa/Skapa won).
  //
  // Where the rules cannot read anything — an image, a PDF without text
  // layer, a PDF pdfjs cannot read — an existing result (an AI
  // interpretation, or what was typed into an earlier one) is KEPT: only the
  // check is added when it is missing, interpreted_by and the status stay.
  async function runRules(id: string): Promise<InvoiceScanRow | null> {
    const scan = await repo.findWithData(id);
    if (!scan || !canPerform("interpret", scan.status) || !scan.data) return null;
    if (scan.source === "einvoice") return runEInvoiceRules(scan);
    const existing = parseResult(scan.result);
    const keepWith = (check: string, file: { hasTextLayer: boolean | null; pageCount: number | null }) => {
      const kept = existing!;
      if (!kept.checks.includes(check)) kept.checks.push(check);
      return repo.writeResult(id, { result: kept, interpretedBy: null, ...file, interpreted: false });
    };
    if (scan.contentType !== "application/pdf") {
      if (existing) return keepWith(TEXTS.image, { hasTextLayer: scan.hasTextLayer, pageCount: scan.pageCount });
      return repo.writeResult(id, {
        result: emptyInvoiceScanResult([TEXTS.image]),
        interpretedBy: "rules",
        hasTextLayer: null,
        pageCount: null,
        interpreted: true,
      });
    }
    let text: PdfText;
    try {
      text = await extract(scan.data);
    } catch (err) {
      if (!(err instanceof PdfUnreadableError)) log("invoice scan: text extraction failed", { scan: scan.scanNumber, error: (err as Error)?.name });
      if (existing) return keepWith(TEXTS.unreadable, { hasTextLayer: scan.hasTextLayer, pageCount: scan.pageCount });
      return repo.writeResult(id, {
        result: emptyInvoiceScanResult([TEXTS.unreadable]),
        interpretedBy: null,
        hasTextLayer: null,
        pageCount: null,
        interpreted: false,
      });
    }
    const textLayer = hasTextLayer(text);
    if (!textLayer && existing) return keepWith(TEXTS.noTextLayer, { hasTextLayer: false, pageCount: text.pageCount });
    const result = textLayer ? await rulesResult(text) : emptyInvoiceScanResult([TEXTS.noTextLayer]);
    if (text.truncated) result.checks.push(`PDF:en har ${text.pageCount} sidor — bara de ${PDF_MAX_PAGES} första lästes`);
    return repo.writeResult(id, {
      result,
      interpretedBy: "rules",
      hasTextLayer: textLayer,
      pageCount: text.pageCount,
      interpreted: true,
    });
  }

  // E-faktura: the result straight out of the received UBL (einvoice-
  // result.ts) — the original read again through the reader, the supplier
  // matched on its identifiers, our article numbers resolved, then the same
  // postProcess (duplicate + purchase order matching) as the rules. An
  // original that cannot be read leaves the scan where it is with the check.
  async function runEInvoiceRules(scan: InvoiceScanRow): Promise<InvoiceScanRow | null> {
    const found = await einvoiceOriginals.forScan(scan.id);
    if (!found) {
      const kept = parseResult(scan.result) ?? emptyInvoiceScanResult();
      if (!kept.checks.includes(TEXTS.einvoiceUnreadable)) kept.checks.push(TEXTS.einvoiceUnreadable);
      return repo.writeResult(scan.id, { result: kept, interpretedBy: null, hasTextLayer: scan.hasTextLayer, pageCount: scan.pageCount, interpreted: false });
    }
    const doc = found.einvoice;
    const numbers = [...new Set(doc.lines.map((l) => l.buyerItemNumber?.trim()).filter((n): n is string => !!n))];
    const [companyId, suppliers, articles] = await Promise.all([companyIdentity(), repo.supplierIdentities(), repo.articleIdsByNumber(numbers)]);
    const extraChecks: string[] = [];
    const pdf = doc.attachments.find((a) => a.mimeCode === "application/pdf");
    if (pdf && pdf.sizeBytes > RECEIVE_ATTACHMENT_MAX_BYTES_TEXT.limit) extraChecks.push(RECEIVE_ATTACHMENT_MAX_BYTES_TEXT.text);
    const result = await postProcess(interpretEInvoice({ einvoice: doc, company: companyId, suppliers, articles, extraChecks }), []);
    return repo.writeResult(scan.id, { result, interpretedBy: "rules", hasTextLayer: true, pageCount: scan.pageCount, interpreted: true });
  }

  // --- AI-tolkningen (spec §3.4–§3.5) ---

  // One AI call on one scan, never inside a transaction: reserve
  // (ai_started_at, atomic UPDATE) → the file and its text layer → the call
  // without any lock → the answer through the same local checks as the rules
  // → written only while the reservation is still ours and the scan pending
  // (a concurrent Avvisa/Skapa wins and the answer is dropped). A failure is
  // not an HTTP error: ai_error gets the Swedish text, never err.message.
  // "manual" (Tolka med AI) throws 404/409 like the other actions;
  // "automatic" quietly does nothing when the scan is not up for it.
  async function runAi(id: string, mode: "manual" | "automatic"): Promise<void> {
    const scan = await repo.findById(id);
    if (!scan) {
      if (mode === "manual") throw new InvoiceScanNotFoundError(id);
      return;
    }
    if (mode === "manual") assertAllowed("interpret", scan.status);
    else if (!canPerform("interpret", scan.status)) return;
    // An e-invoice is structured data: the AI never interprets it.
    if (scan.source === "einvoice") {
      if (mode === "manual") throw new InvoiceScanEinvoiceNoAiError();
      return;
    }
    const config = await settings.read();
    if (config.aiMode === "off" || config.aiApiKey === null || (mode === "automatic" && config.aiMode !== "fallback")) {
      if (mode === "manual") throw new InvoiceScanAiNotConfiguredError();
      return;
    }

    const reservedAt = await repo.reserveAi(id, new Date());
    if (!reservedAt) {
      if (mode === "automatic") return;
      const now = await repo.findById(id);
      if (!now) throw new InvoiceScanNotFoundError(id);
      assertAllowed("interpret", now.status);
      throw new InvoiceScanBusyError();
    }

    const fail = async (text: string) => {
      const written = await repo.writeAiError(id, reservedAt, text);
      if (!written) log("invoice scan: AI error dropped, the scan changed meanwhile", { scan: scan.scanNumber });
    };
    try {
      const file = await repo.findWithData(id);
      // Converted meanwhile (data moved): the conditional write drops it.
      if (!file?.data) return await fail(AI_ERROR_TEXTS.unexpected);
      const contentType = file.contentType as InvoiceInterpreterFile["contentType"];
      if (contentType !== "application/pdf" && base64Length(file.data.length) > AI_IMAGE_MAX_BASE64_CHARS) {
        return await fail(AI_TEXTS.imageTooLarge);
      }

      // The text layer (when the PDF has one): page count, the rounding line
      // and the purchase order tokens for the local checks.
      let lines: PdfTextLine[] = [];
      let textLayer = file.hasTextLayer;
      let pageCount = file.pageCount;
      if (contentType === "application/pdf") {
        try {
          const text = await extract(file.data);
          textLayer = hasTextLayer(text);
          pageCount = text.pageCount;
          if (textLayer) lines = allLines(text);
        } catch {
          // pdfjs could not read it — the AI service may still.
        }
        if (pageCount !== null && pageCount > AI_PDF_MAX_PAGES) return await fail(AI_TEXTS.tooManyPages);
      }

      // Dagens tak, counted atomically right before the call (a scan that
      // never reaches the service costs nothing).
      if (mode === "automatic" && !(await repo.claimAutomaticAiCall(today(), AI_AUTOMATIC_DAILY_MAX))) {
        return await fail(AI_DAILY_CAP_TEXT);
      }

      const companyId = await companyIdentity();
      const answer = await interpreters({ apiKey: config.aiApiKey, model: config.aiModel }).interpret(
        { contentType, data: file.data },
        { companyName: companyId.name, companyOrgNumber: companyId.orgNumber, today: today() }
      );
      const fields = aiInvoiceFieldsSchema.safeParse(answer.fields);
      if (!fields.success) throw new InvoiceInterpreterError("invalid_response", "AiInvoiceFields");

      const result = interpretAiAnswer({ fields: fields.data, company: companyId, suppliers: await repo.supplierIdentities(), today: today(), lines });
      await postProcess(result, lines);
      const written = await repo.writeAiResult(id, reservedAt, {
        result,
        aiError: answer.truncated ? AI_TEXTS.truncated : null,
        hasTextLayer: textLayer,
        pageCount,
      });
      if (!written) log("invoice scan: AI answer dropped, the scan changed meanwhile", { scan: scan.scanNumber });
    } catch (err) {
      if (err instanceof InvoiceInterpreterError) {
        log("invoice scan: AI interpretation failed", { scan: scan.scanNumber, kind: err.kind, detail: err.detail });
        await fail(AI_ERROR_TEXTS[err.kind]);
      } else {
        // Never err.message: it may carry the provider's text.
        log("invoice scan: AI interpretation crashed", { scan: scan.scanNumber, error: (err as Error)?.name });
        await fail(AI_ERROR_TEXTS.unexpected).catch(() => {});
      }
    }
  }

  // Automatic AI (läge "Automatiskt när reglerna inte räcker"): after the
  // rules, when they were not enough (rulesSufficient false, no text layer,
  // an image or an unreadable PDF). An e-mailed scan only when the sender
  // passes avsändarregeln — which needs the letter's authenticated domains
  // from the e-mail job; without them nothing runs. Skipped silently
  // otherwise.
  async function automaticAiFor(id: string, mail: AutomaticAiMailContext | undefined): Promise<void> {
    const scan = await repo.findById(id);
    if (!scan || !canPerform("interpret", scan.status) || scan.interpretedBy === "ai") return;
    const config = await settings.read();
    if (config.aiMode !== "fallback" || config.aiApiKey === null) return;
    const result = parseResult(scan.result);
    const rulesEnough = scan.contentType === "application/pdf" && scan.hasTextLayer === true && result !== null && rulesSufficient(result);
    if (rulesEnough) return;
    if (scan.source === "einvoice") return;
    if (scan.source === "email") {
      if (!mail || !senderAllowsAutomaticAi(scan.emailFrom, await repo.knownSenderAddresses(), mail.authenticatedDomains)) return;
    }
    await runAi(id, "automatic");
  }

  // A converted scan shows the created supplier invoice's supplier, number,
  // date and amount (what was typed in on Skapa), not the proposal's.
  type CreatedColumns = {
    supplierInvoiceRegistrationNumber: string | null;
    createdSupplierId: string | null;
    createdSupplierName: string | null;
    createdInvoiceNumber: string | null;
    createdInvoiceDate: string | null;
    createdGrossAmount: string | null;
    createdCurrency: string | null;
  };
  function createdInvoice(row: CreatedColumns) {
    if (row.createdInvoiceNumber === null || row.createdSupplierId === null) return null;
    return {
      registrationNumber: row.supplierInvoiceRegistrationNumber,
      supplierId: row.createdSupplierId,
      supplierName: row.createdSupplierName,
      invoiceNumber: row.createdInvoiceNumber,
      invoiceDate: row.createdInvoiceDate,
      grossAmount: row.createdGrossAmount === null ? null : Number(row.createdGrossAmount),
      currency: row.createdCurrency,
    };
  }
  function stripCreated<T extends CreatedColumns>(row: T) {
    const {
      createdSupplierId: _a,
      createdSupplierName: _b,
      createdInvoiceNumber: _c,
      createdInvoiceDate: _d,
      createdGrossAmount: _e,
      createdCurrency: _f,
      ...rest
    } = row;
    return rest;
  }

  function listRow(row: Awaited<ReturnType<InvoiceScanRepository["list"]>>["rows"][number]) {
    const { result: raw, ...columns } = row;
    const result = parseResult(raw);
    const created = row.status === "converted" ? createdInvoice(row) : null;
    return {
      ...stripCreated(columns),
      supplierName: created ? created.supplierName : row.supplierName,
      supplierId: created ? created.supplierId : (result?.supplier.matchedSupplierId ?? null),
      invoiceNumber: created ? created.invoiceNumber : (result?.invoiceNumber.value ?? null),
      grossAmount: created ? created.grossAmount : (result?.grossAmount.value ?? null),
      currency: created ? created.currency : (result?.currency.value ?? null),
      // Osäker: a pending scan whose main fields are not all sure.
      uncertain: result !== null && (row.status === "new" || row.status === "interpreted") && isUncertain(result),
    };
  }

  const service = {
    async list(query: ListInvoiceScansQuery) {
      const { rows, total } = await repo.list(query);
      return { rows: rows.map(listRow), total };
    },

    async get(id: string) {
      const row = await repo.findById(id);
      if (!row) throw new InvoiceScanNotFoundError(id);
      const { result: raw, ...columns } = row;
      const result = parseResult(raw);
      const { poMatching, aiMode, aiApiKey } = await settings.read();
      const created = row.status === "converted" ? createdInvoice(row) : null;
      // E-faktura: where it came from and what the original carries (the
      // reception row and its stored attachment list — the XML is not
      // parsed here).
      const original = row.source === "einvoice" ? await einvoiceOriginals.infoForScan(id) : null;
      // The rows' articles as the review shows them (read now, not stored).
      const articleIds = [...new Set((result?.rows ?? []).flatMap((r) => (r.articleId === null ? [] : [r.articleId])))];
      const rowArticles = await repo.articlesBrief(articleIds);
      return {
        ...stripCreated(columns),
        supplierName: created ? created.supplierName : row.supplierName,
        // Skapad: the supplier invoice as it was created (null otherwise).
        createdInvoice: created,
        einvoice: original
          ? {
              environment: original.environment,
              senderEndpoint: original.senderEndpoint,
              senderName: original.senderName,
              receivedAt: original.receivedAt.toISOString(),
              attachments: original.attachments,
            }
          : null,
        result,
        rowArticles,
        // A stored result in an unknown shape — Tolka igen replaces it.
        resultOutdated: raw !== null && result === null,
        uncertain: result !== null && isUncertain(result),
        // Tolka med AI is offered: a key is set and the mode is not Av
        // (derived, never stored).
        aiAvailable: aiMode !== "off" && aiApiKey !== null,
        poMatching,
      };
    },

    async readFile(id: string) {
      const file = await repo.readFile(id);
      if (!file) throw new InvoiceScanNotFoundError(id);
      return file;
    },

    // One or several files. A bad file never fails the others: rejected
    // (type, size, content) and duplicates are reported beside the created
    // ones. The rules run per created scan after its insert (the scan exists
    // even if they crash), before the answer.
    async upload(files: UploadedFile[], userId: string | null) {
      const created: ReturnType<typeof listRow>[] = [];
      const duplicates: { filename: string; existing: ExistingScan }[] = [];
      const rejected: { filename: string; reason: string }[] = [];
      for (const file of files) {
        if (!(INVOICE_SCAN_FILE_TYPES as readonly string[]).includes(file.contentType)) {
          rejected.push({ filename: file.filename, reason: TEXTS.wrongType });
          continue;
        }
        if (file.truncated) {
          rejected.push({ filename: file.filename, reason: TEXTS.tooLarge });
          continue;
        }
        if (file.data.length === 0) {
          rejected.push({ filename: file.filename, reason: TEXTS.empty });
          continue;
        }
        if (!hasSignature(file.contentType, file.data)) {
          rejected.push({ filename: file.filename, reason: TEXTS.notMatchingType });
          continue;
        }
        const sha256 = createHash("sha256").update(file.data).digest("hex");
        const inserted = await repo.insert({
          source: "upload",
          filename: file.filename.slice(0, 255),
          contentType: file.contentType,
          sizeBytes: file.data.length,
          sha256,
          data: file.data,
          uploadedBy: userId,
        });
        if (!inserted.ok) {
          duplicates.push({ filename: file.filename, existing: inserted.existing });
          continue;
        }
        await audit.log({
          entityType: "invoice_scan",
          entityId: inserted.scan.scanNumber,
          action: "received",
          detail: { source: "upload", filename: inserted.scan.filename, sizeBytes: inserted.scan.sizeBytes, sha256 },
          userId,
        });
        try {
          await runRules(inserted.scan.id);
        } catch (err) {
          log("invoice scan: interpretation failed", { scan: inserted.scan.scanNumber, error: (err as Error)?.name });
        }
        const row = await repo.listRow(inserted.scan.id);
        if (row) created.push(listRow(row));
      }
      return { created, duplicates, rejected };
    },

    // Tolka igen (rules) or Tolka med AI (synchronous, 10–60 s; an AI
    // failure answers with the detail and its aiError, not an HTTP error).
    async interpret(id: string, engine: InvoiceScanEngine) {
      const scan = await repo.findById(id);
      if (!scan) throw new InvoiceScanNotFoundError(id);
      assertAllowed("interpret", scan.status);
      if (engine === "ai") {
        await runAi(id, "manual");
        return service.get(id);
      }
      const written = await runRules(id);
      if (!written) {
        const now = await repo.findById(id);
        if (!now) throw new InvoiceScanNotFoundError(id);
        assertAllowed("interpret", now.status);
      }
      return service.get(id);
    },

    // --- E-faktura (spec 2026-11-05-e-faktura-mottagning) ---

    // The inbox post for a received e-invoice, inside the reception's
    // transaction: source einvoice, the PDF (embedded or the copy) as the
    // file, in a SAVEPOINT so a live duplicate on sha256 burns no FI- number.
    async importEInvoiceInTx(tx: Parameters<InvoiceScanRepository["insertScanInTx"]>[0], input: EInvoiceImportInput): Promise<EInvoiceImportOutcome> {
      const outcome = await repo.insertScanInTx(tx, {
        source: "einvoice",
        filename: input.filename.slice(0, 255),
        contentType: "application/pdf",
        sizeBytes: input.pdf.length,
        sha256: input.sha256,
        data: input.pdf,
        uploadedBy: null,
      });
      if (outcome.ok) return outcome;
      return { ok: false, reason: "duplicate", existing: { id: outcome.existing.id, scanNumber: outcome.existing.scanNumber } };
    },

    // The interpretation of freshly received e-invoice posts, after the
    // reception's commit and ack; a crash is logged, never thrown.
    async interpretEInvoices(ids: string[]): Promise<void> {
      await service.interpretReceived(ids);
    },

    // Only the posts a crashed run left `new` without a result.
    async interpretEInvoicesIfNew(ids: string[]): Promise<void> {
      const pending: string[] = [];
      for (const id of ids) {
        const scan = await repo.findById(id);
        if (scan && scan.status === "new" && scan.result === null) pending.push(id);
      }
      await service.interpretReceived(pending);
    },

    // Ladda ned original (XML): kept after the conversion too.
    async einvoiceOriginal(id: string) {
      const scan = await repo.findById(id);
      if (!scan) throw new InvoiceScanNotFoundError(id);
      const original = scan.source === "einvoice" ? await einvoiceOriginals.originalXml(id) : null;
      if (!original) throw new InvoiceScanEinvoiceOriginalNotFoundError(id);
      return original;
    },

    async einvoiceAttachment(id: string, index: number) {
      const scan = await repo.findById(id);
      if (!scan) throw new InvoiceScanNotFoundError(id);
      const attachment = scan.source === "einvoice" ? await einvoiceOriginals.attachment(id, index) : null;
      if (!attachment) throw new InvoiceScanEinvoiceOriginalNotFoundError(id);
      return attachment;
    },

    // The rules on scans the e-mail job just imported (after the letter's
    // transaction and its move): one at a time, outside any transaction; a
    // crash is logged and leaves the scan in new — never thrown.
    async interpretReceived(ids: string[]): Promise<void> {
      for (const id of ids) {
        try {
          await runRules(id);
        } catch (err) {
          log("invoice scan: interpretation failed", { scan: id, error: (err as Error)?.name });
        }
      }
    },

    // Automatic AI on newly arrived scans (the upload route after its
    // answer, the e-mail job after the letter's import): queued so that one
    // scan at a time goes to the AI service in this process, never in a
    // transaction. Never throws; resolves when these scans are done. `mail`
    // is the letter's authentication (the e-mail job only).
    automaticAi(ids: string[], mail?: AutomaticAiMailContext): Promise<void> {
      const run = automaticQueue.then(async () => {
        for (const id of ids) {
          try {
            await automaticAiFor(id, mail);
          } catch (err) {
            log("invoice scan: automatic AI failed", { scan: id, error: (err as Error)?.name });
          }
        }
      });
      automaticQueue = run;
      return run;
    },

    // Skapa leverantörsfaktura: ONE transaction — the scan locked FOR
    // UPDATE (pending, else 409), the supplier invoice draft through the
    // supplier invoice service's own createInTx, the file moved into
    // supplier_invoice_files (same name, type and sha256), the scan
    // converted with data = NULL, and the leverantörsinlärning. A duplicate
    // invoice number (409 as today) changes nothing. The rate lookup and the
    // text extraction for the learning happen before the transaction.
    async convert(id: string, input: CreateSupplierInvoiceInput, userId: string) {
      const scan = await repo.findWithData(id);
      if (!scan) throw new InvoiceScanNotFoundError(id);
      assertAllowed("convert", scan.status);

      // The leverantörsinlärning reads the supplier's own layout; an
      // e-invoice post's PDF may be Nav's copy, so nothing is learned.
      let labels: HintLabel[] = [];
      if (scan.source !== "einvoice" && scan.data && scan.contentType === "application/pdf" && scan.hasTextLayer !== false) {
        try {
          const text = await extract(scan.data);
          if (hasTextLayer(text)) {
            const purchaseOrderReference = input.purchaseOrderId ? await repo.purchaseOrderNumber(input.purchaseOrderId) : null;
            const nonZero = (v: number | undefined) => (v === undefined || Math.abs(v) < 0.005 ? null : v);
            const finals: FinalValues = {
              invoiceNumber: input.invoiceNumber,
              invoiceDate: input.invoiceDate,
              dueDate: input.dueDate ?? null,
              paymentReference: input.paymentReference?.value ?? null,
              grossAmount: nonZero(input.grossAmount),
              netAmount: nonZero(input.netAmount),
              vatAmount: nonZero(input.vatAmount),
              purchaseOrderReference,
            };
            labels = learnLabels(allLines(text), finals);
          }
        } catch {
          // An unreadable file learns nothing; the conversion goes on.
          labels = [];
        }
      }

      const prepared = await supplierInvoices.prepareCreate(input);
      const { invoice, file } = await repo.transaction(async (tx) => {
        const locked = await repo.lockInTx(tx, id);
        if (!locked) throw new InvoiceScanNotFoundError(id);
        assertAllowed("convert", locked.status);
        if (!locked.data) throw new InvalidStatusTransitionError("The invoice scan has no file to move");
        const created = await supplierInvoices.createInTx(tx, input, userId, prepared);
        const fileRow = await repo.insertInvoiceFileInTx(tx, {
          supplierInvoiceId: created.id,
          filename: locked.filename,
          contentType: locked.contentType,
          sizeBytes: locked.sizeBytes,
          sha256: locked.sha256,
          data: locked.data,
          uploadedBy: userId,
        });
        const converted = await repo.markConvertedInTx(tx, id, { supplierInvoiceId: created.id, supplierInvoiceFileId: fileRow.id });
        if (!converted) throw new InvalidStatusTransitionError("The invoice scan was changed by someone else");
        await repo.upsertHintsInTx(tx, input.supplierId, labels);
        return { invoice: created, file: fileRow };
      });

      await supplierInvoices.auditCreated(invoice, userId, { fromScan: scan.scanNumber });
      await audit.log({
        entityType: "supplier_invoice",
        entityId: invoice.registrationNumber,
        action: "file_added",
        detail: { filename: file.filename, sizeBytes: file.sizeBytes, sha256: file.sha256, fromScan: scan.scanNumber },
        userId,
      });
      await audit.log({
        entityType: "invoice_scan",
        entityId: scan.scanNumber,
        action: "converted",
        detail: { supplierInvoice: invoice.registrationNumber, learnedLabels: labels.length },
        userId,
      });
      return supplierInvoices.getInvoice(invoice.id);
    },

    async reject(id: string, reason: string, userId: string | null) {
      const scan = await repo.findById(id);
      if (!scan) throw new InvoiceScanNotFoundError(id);
      assertAllowed("reject", scan.status);
      const row = await repo.reject(id, reason, userId);
      if (!row) throw new InvalidStatusTransitionError("The invoice scan was changed by someone else");
      await audit.log({ entityType: "invoice_scan", entityId: row.scanNumber, action: "rejected", detail: { reason }, userId });
      return service.get(id);
    },

    async restore(id: string, userId: string | null) {
      const scan = await repo.findById(id);
      if (!scan) throw new InvoiceScanNotFoundError(id);
      assertAllowed("restore", scan.status);
      const result = await repo.restore(id);
      if (!result.ok) {
        if (result.reason === "duplicate") throw new InvoiceScanDuplicateError(result.existing);
        throw new InvalidStatusTransitionError("The invoice scan was changed by someone else");
      }
      await audit.log({ entityType: "invoice_scan", entityId: result.scan.scanNumber, action: "restored", userId });
      return service.get(id);
    },

    // Räkenskapsinformation: only a rejected scan (the user has judged that
    // the file is not an invoice) can be deleted — logged with the file's
    // name, sha256 and the reason.
    async remove(id: string, userId: string | null) {
      const scan = await repo.findById(id);
      if (!scan) throw new InvoiceScanNotFoundError(id);
      assertAllowed("delete", scan.status);
      const deleted = await repo.deleteRejected(id);
      if (!deleted) throw new InvalidStatusTransitionError("The invoice scan was changed by someone else");
      await audit.log({
        entityType: "invoice_scan",
        entityId: deleted.scanNumber,
        action: "deleted",
        detail: { filename: deleted.filename, sha256: deleted.sha256, reason: deleted.rejectedReason },
        userId,
      });
    },
  };

  return service;
}

export type InvoiceScanService = ReturnType<typeof createInvoiceScanService>;
