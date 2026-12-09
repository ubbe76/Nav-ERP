import { createHash } from "node:crypto";
import {
  emptyOrderConfirmationResult,
  enteredBasePrice,
  enteredBaseQuantity,
  INVOICE_SCAN_FILE_TYPES,
  orderConfirmationResultSchema,
  PURCHASE_ORDER_OPEN_STATUSES,
  roundUpToMultiple,
  toUnitPrice,
  toUnitQuantity,
  type ApplyOrderConfirmationInput,
  type InvoiceScanAiMode,
  type InvoiceScanAiModel,
  type InvoiceScanEngine,
  type ListOrderConfirmationsQuery,
  type OrderConfirmationResult,
  type OrderConfirmationStatus,
} from "@navet/shared";
import type { Tx } from "@navet/db";
import type { AuditWriter } from "../../system/repository/audit.repository.js";
import { stockholmToday } from "../../system/service/delivery-days.js";
import type { OrderConfirmationApplyPlan, OrderConfirmationApplyResult } from "../repository/purchase.repository.js";
import {
  catalogTierFor,
  standardCostBlocker,
  supplierPriceBlocker,
  type StandardCostBlocker,
  type SupplierPriceBlocker,
} from "./order-confirmation/price-updates.js";
import type { ExistingConfirmation, OrderConfirmationRepository } from "../repository/order-confirmation.repository.js";
import { InvalidStatusTransitionError, PurchaseOrderNotFoundError, PurchaseOrderRowNotFoundError, OverReceiptError } from "./purchase.service.js";
import { AI_AUTOMATIC_DAILY_MAX, AI_DAILY_CAP_TEXT, type InvoiceScanCompanyReader, type UploadedFile } from "./invoice-scan.service.js";
import { allLines, extractPdfText, hasTextLayer, PDF_MAX_PAGES, PdfUnreadableError, type PdfText, type PdfTextLine } from "./invoice-scan/pdf-text.js";
import { matchInvoiceRows, matchPurchaseOrder, purchaseOrderTokens } from "./invoice-scan/po-matching.js";
import { AI_IMAGE_MAX_BASE64_CHARS, AI_PDF_MAX_PAGES, base64Length } from "./invoice-scan/ai-fields.js";
import { claudeInterpreterFactory } from "./invoice-scan/claude-interpreter.js";
import {
  AI_ERROR_TEXTS,
  AI_TEXTS,
  InvoiceInterpreterError,
  type InvoiceInterpreterFactory,
  type InvoiceInterpreterFile,
} from "./invoice-scan/invoice-interpreter.js";
import { aiOrderConfirmationFieldsSchema } from "./order-confirmation/ai-fields.js";
import { interpretOrderConfirmationAi } from "./order-confirmation/ai.js";
import { senderAllowsAutomaticAi } from "./invoice-scan/sender-rule.js";
import { hasSignature } from "./invoice-scan/file-signature.js";
import type { CompanyIdentity, SupplierIdentity } from "./invoice-scan/rules-interpreter.js";
import { interpretOrderConfirmationRules } from "./order-confirmation/rules.js";

// Ordererkännanden — the service (spec 2026-11-30-ordererkannanden). The
// file comes through the inbox (upload) or the purchase order card (card);
// the rules interpret it (the AI is step 3); a person reviews the proposal
// beside the original and applies it to the purchase order (Bekräfta
// ordern) — one transaction in the purchase repository.

export class OrderConfirmationNotFoundError extends Error {
  constructor(id: string) {
    super(`Order confirmation ${id} not found`);
    this.name = "OrderConfirmationNotFoundError";
  }
}

// The same file is already among the order confirmations (not rejected). 409
// with the existing one.
export class OrderConfirmationDuplicateError extends Error {
  constructor(public existing: ExistingConfirmation) {
    super(`The file is already an order confirmation, ${existing.confirmationNumber}`);
    this.name = "OrderConfirmationDuplicateError";
  }
}

// The card's button on an order that is no longer open (received, closed or
// cancelled). 409.
export class OrderConfirmationOrderClosedError extends Error {
  constructor(orderNumber: string) {
    super(`Purchase order ${orderNumber} is not open`);
    this.name = "OrderConfirmationOrderClosedError";
  }
}

// Tolka med AI without a configured AI interpretation for order
// confirmations (läge Av, or no API key). 409.
export class OrderConfirmationAiNotConfiguredError extends Error {
  constructor() {
    super("AI interpretation of order confirmations is not configured");
    this.name = "OrderConfirmationAiNotConfiguredError";
  }
}

// Uppdatera leverantörens pris on a row whose price cannot follow: a lego
// row, no catalog row for the order's supplier, a catalog in another
// currency (price-updates.ts). 409 with the reason.
export class OrderConfirmationSupplierPriceError extends Error {
  constructor(
    readonly reason: SupplierPriceBlocker,
    readonly rowId: string
  ) {
    super(`The supplier's catalog price cannot follow this row (${reason})`);
    this.name = "OrderConfirmationSupplierPriceError";
  }
}

// Uppdatera standardpris on a lego row or a manufactured article (its
// standard price comes from its calculation). 409 with the reason.
export class OrderConfirmationStandardCostError extends Error {
  constructor(
    readonly reason: StandardCostBlocker,
    readonly rowId: string
  ) {
    super(`The article's standard price cannot follow this row (${reason})`);
    this.name = "OrderConfirmationStandardCostError";
  }
}

// Uppdatera standardpris needs Artiklar — the permission the article card's
// own price needs (Inköp alone writes the order and the catalog). 403.
export class OrderConfirmationStandardCostNotAllowedError extends Error {
  constructor() {
    super("Changing the standard price takes the permission Artiklar");
    this.name = "OrderConfirmationStandardCostNotAllowedError";
  }
}

// An AI interpretation of the file is already running. 409.
export class OrderConfirmationBusyError extends Error {
  constructor() {
    super("An AI interpretation of the order confirmation is already running");
    this.name = "OrderConfirmationBusyError";
  }
}

const TEXTS = {
  unreadable: "PDF:en gick inte att läsa",
  noTextLayer: "PDF:en saknar textlager (skannad) — fyll i fälten för hand",
  image: "Bilder tolkas inte lokalt — fyll i fälten för hand",
  tooLarge: "Filen är för stor — max 20 MB",
  empty: "Filen är tom",
  wrongType: "Filtypen stöds inte — ladda upp PDF, JPEG eller PNG",
  notMatchingType: "Filens innehåll är inte en PDF, JPEG eller PNG",
  otherSupplier: (name: string) => `Ordererkännandet verkar komma från en annan leverantör än inköpsorderns (${name})`,
};

// The statuses each action is allowed from (as invoice-scan-status.ts).
type Action = "interpret" | "apply" | "reject" | "restore" | "delete";
const ALLOWED_FROM: Record<Action, readonly OrderConfirmationStatus[]> = {
  interpret: ["new", "interpreted"],
  apply: ["new", "interpreted"],
  reject: ["new", "interpreted"],
  restore: ["rejected"],
  delete: ["rejected"],
};

function parseResult(raw: unknown): OrderConfirmationResult | null {
  if (raw === null || raw === undefined) return null;
  const parsed = orderConfirmationResultSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

// The rows of an order for the review page, in the ROW's unit (as the card
// shows them; Bekräfta ordern takes quantity and price in the row's unit).
function displayRow(r: Awaited<ReturnType<OrderConfirmationRepository["purchaseOrderRows"]>>[number], orderCurrency: string) {
  const lego = r.moOperationId !== null;
  const catalog = r.catalogId
    ? {
        currency: r.catalogCurrency!,
        price: r.catalogPrice === null ? null : Number(r.catalogPrice),
        priceBreaks: r.catalogBreaks.map((b) => ({ fromQuantity: b.fromQuantity, price: b.price })),
      }
    : null;
  const tier = catalog ? catalogTierFor(catalog, Number(r.quantityOrdered)) : null;
  return {
    id: r.id,
    articleId: r.articleId,
    articleNumber: r.articleNumber,
    articleName: r.articleName,
    supplierArticleNumber: r.supplierArticleNumber,
    unitCode: r.unitCode,
    quantity: toUnitQuantity(Number(r.quantityOrdered), r.unitFactor),
    quantityReceived: toUnitQuantity(Number(r.quantityReceived), r.unitFactor),
    unitPrice: toUnitPrice(Number(r.unitPrice), r.unitFactor),
    expectedDeliveryDate: r.expectedDeliveryDate,
    confirmedDeliveryDate: r.confirmedDeliveryDate,
    unitFactor: r.unitFactor === null ? null : Number(r.unitFactor),
    baseUnitCode: r.baseUnitCode,
    // What Bekräfta ordern can also write (price-updates.ts): the catalog
    // price the row's quantity uses, in the row's unit (fromQuantity = the
    // staffel step in the base unit, null = grundpris), and the standard
    // price in SEK per base unit — each with why it cannot follow.
    supplierPrice: {
      current: tier && tier.price !== null ? toUnitPrice(tier.price, r.unitFactor) : null,
      fromQuantity: tier && tier.tier.kind === "break" ? tier.tier.fromQuantity : null,
      currency: catalog?.currency ?? null,
      blocker: supplierPriceBlocker(lego, catalog, orderCurrency),
    },
    standardCost: {
      current: r.standardCost === null ? null : Number(r.standardCost),
      blocker: standardCostBlocker(lego, r.articleType),
    },
  };
}

export function createOrderConfirmationService(deps: {
  repo: OrderConfirmationRepository;
  // applyOrderConfirmation of the purchase repository (the order's tables).
  applyToOrder: (
    orderId: string,
    plan: OrderConfirmationApplyPlan,
    finish: (tx: Tx) => Promise<boolean>
  ) => Promise<OrderConfirmationApplyResult>;
  // The invoice scan's readers: the active suppliers' identifiers and the
  // purchase order series' prefix.
  identities: {
    supplierIdentities(): Promise<SupplierIdentity[]>;
    purchaseOrderPrefix(): Promise<string>;
    // Avsändarregeln (automatic AI on an e-mailed confirmation): the known
    // suppliers' and users' addresses.
    knownSenderAddresses?(): Promise<{ suppliers: string[]; users: string[] }>;
  };
  company: InvoiceScanCompanyReader;
  // Avrundning: a changed quantity rounds up like the card's Ändra.
  articles: { getArticle(id: string): Promise<{ rounding: string | null } | null> };
  // The invoice scanning's settings: the order confirmations' own AI mode,
  // the shared key and model.
  settings?: { read(): Promise<{ orderConfirmationAiMode: InvoiceScanAiMode; aiApiKey: string | null; aiModel: InvoiceScanAiModel }> };
  // The AI interpretation: Claude by default, a fake in tests.
  interpreters?: InvoiceInterpreterFactory;
  // Dagens tak för automatisk AI-tolkning — the invoice inbox's counter,
  // shared (one daily cap for every automatic AI call).
  claimAutomaticAiCall?: (day: string, max: number) => Promise<boolean>;
  audit?: AuditWriter;
  today?: () => string;
  extractText?: (data: Buffer) => Promise<PdfText>;
  log?: (msg: string, extra?: unknown) => void;
}) {
  const { repo, identities, company } = deps;
  const settings = deps.settings ?? { read: async () => ({ orderConfirmationAiMode: "off" as const, aiApiKey: null, aiModel: "claude-opus-5-5" as const }) };
  const interpreters = deps.interpreters ?? claudeInterpreterFactory;
  const claimAutomaticAiCall = deps.claimAutomaticAiCall ?? (async () => true);
  // Automatic AI runs one confirmation at a time in this process.
  let automaticQueue: Promise<void> = Promise.resolve();
  const audit = deps.audit ?? { log: async () => {} };
  const today = deps.today ?? stockholmToday;
  const extract = deps.extractText ?? ((data: Buffer) => extractPdfText(data));
  const log = deps.log ?? ((msg: string, extra?: unknown) => console.error(msg, extra));

  function assertAllowed(action: Action, status: OrderConfirmationStatus) {
    if (!ALLOWED_FROM[action].includes(status)) {
      throw new InvalidStatusTransitionError(`Cannot ${action} an order confirmation in status "${status}"`);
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

  // The order the confirmation is about. From the card: that order, its
  // supplier, and a check when the paper looks like another supplier's.
  // Otherwise among the matched supplier's open orders: our number (with the
  // series' prefix ⇒ high), the order's Leverantörens ordernummer (high), a
  // bare number (low), or the supplier's only order waiting for its
  // confirmation (low).
  async function postProcess(result: OrderConfirmationResult, lines: PdfTextLine[], presetOrderId: string | null) {
    await matchOrder(result, lines, presetOrderId);
    await matchRows(result);
    return result;
  }

  // The AI's rows against the order's: the supplier's article number, our
  // number in the text, then quantity + price (the invoice scan's
  // matchInvoiceRows, with the ordered quantity as what may be confirmed).
  async function matchRows(result: OrderConfirmationResult) {
    const orderId = result.purchaseOrderId.value;
    if (result.rows.length === 0 || !orderId) return;
    const order = await repo.purchaseOrderBrief(orderId);
    if (!order) return;
    const orderRows = await repo.purchaseOrderRows(order.id, order.supplierId);
    result.rows = matchInvoiceRows(
      result.rows,
      orderRows.map((r) => ({
        id: r.id,
        articleId: r.articleId,
        articleNumber: r.articleNumber,
        supplierArticleNumber: r.supplierArticleNumber,
        unitPrice: toUnitPrice(Number(r.unitPrice), r.unitFactor),
        openQuantity: toUnitQuantity(Number(r.quantityOrdered), r.unitFactor),
      }))
    );
  }

  async function matchOrder(result: OrderConfirmationResult, lines: PdfTextLine[], presetOrderId: string | null) {
    if (presetOrderId) {
      const order = await repo.purchaseOrderBrief(presetOrderId);
      if (order) {
        result.purchaseOrderId = { value: order.id, confidence: "high", source: "purchase_order" };
        const matched = result.supplier.matchedSupplierId;
        if (matched !== null && matched !== order.supplierId) result.checks.push(TEXTS.otherSupplier(order.supplierName));
        result.supplier = { ...result.supplier, matchedSupplierId: order.supplierId, confidence: "high", candidates: [] };
        result.supplier.name = { value: order.supplierName, confidence: "high", source: "purchase_order" };
        // The supplier is the order's now: the "no supplier" check goes.
        result.checks = result.checks.filter((c) => !c.startsWith("Ingen leverantör i registret") && !c.startsWith("Flera leverantörer"));
      }
      return;
    }
    const supplierId = result.supplier.matchedSupplierId;
    if (!supplierId) return;
    const [orders, prefix] = await Promise.all([repo.openPurchaseOrders(supplierId), identities.purchaseOrderPrefix()]);
    const tokens = purchaseOrderTokens(
      lines.map((l) => l.text),
      prefix
    );
    // The supplier's own number names its order too.
    if (result.supplierOrderNumber.value) tokens.push(result.supplierOrderNumber.value);
    const match = matchPurchaseOrder({ reference: result.purchaseOrderReference.value, tokens, orders, prefix });
    if (match) result.purchaseOrderId = { value: match.purchaseOrderId, confidence: match.confidence, source: "rules" };
  }

  // Tolka med AI (manual) or automatic AI: the invoice inbox's shape — the
  // reservation, the limits before the call, the daily cap for automatic
  // calls, the local checks on the answer (order-confirmation/ai.ts), the
  // order and row matching, a conditional write. An AI failure is no HTTP
  // error: the detail carries aiError and the previous result stays.
  async function runAi(id: string, mode: "manual" | "automatic"): Promise<void> {
    const row = await repo.findById(id);
    if (!row) {
      if (mode === "manual") throw new OrderConfirmationNotFoundError(id);
      return;
    }
    if (mode === "manual") assertAllowed("interpret", row.status);
    else if (!ALLOWED_FROM.interpret.includes(row.status)) return;
    const config = await settings.read();
    const aiMode = config.orderConfirmationAiMode;
    if (aiMode === "off" || config.aiApiKey === null || (mode === "automatic" && aiMode !== "fallback")) {
      if (mode === "manual") throw new OrderConfirmationAiNotConfiguredError();
      return;
    }
    const reservedAt = await repo.reserveAi(id, new Date());
    if (!reservedAt) {
      if (mode === "automatic") return;
      const now = await repo.findById(id);
      if (!now) throw new OrderConfirmationNotFoundError(id);
      assertAllowed("interpret", now.status);
      throw new OrderConfirmationBusyError();
    }
    const fail = async (text: string) => {
      const written = await repo.writeAiError(id, reservedAt, text);
      if (!written) log("order confirmation: AI error dropped, the confirmation changed meanwhile", { confirmation: row.confirmationNumber });
    };
    try {
      const file = await repo.findWithData(id);
      if (!file) return await fail(AI_ERROR_TEXTS.unexpected);
      const contentType = file.contentType as InvoiceInterpreterFile["contentType"];
      if (contentType !== "application/pdf" && base64Length(file.data.length) > AI_IMAGE_MAX_BASE64_CHARS) return await fail(AI_TEXTS.imageTooLarge);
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
      if (mode === "automatic" && !(await claimAutomaticAiCall(today(), AI_AUTOMATIC_DAILY_MAX))) return await fail(AI_DAILY_CAP_TEXT);

      const companyId = await companyIdentity();
      const answer = await interpreters({ apiKey: config.aiApiKey, model: config.aiModel }).interpretOrderConfirmation(
        { contentType, data: file.data },
        { companyName: companyId.name, companyOrgNumber: companyId.orgNumber, today: today() }
      );
      const fields = aiOrderConfirmationFieldsSchema.safeParse(answer.fields);
      if (!fields.success) throw new InvoiceInterpreterError("invalid_response", "AiOrderConfirmationFields");
      const result = interpretOrderConfirmationAi({ fields: fields.data, company: companyId, suppliers: await identities.supplierIdentities(), today: today(), lines });
      await postProcess(result, lines, file.purchaseOrderId);
      const written = await repo.writeAiResult(id, reservedAt, { result, aiError: answer.truncated ? AI_TEXTS.truncated : null, hasTextLayer: textLayer, pageCount });
      if (!written) log("order confirmation: AI answer dropped, the confirmation changed meanwhile", { confirmation: row.confirmationNumber });
    } catch (err) {
      if (err instanceof InvoiceInterpreterError) {
        log("order confirmation: AI interpretation failed", { confirmation: row.confirmationNumber, kind: err.kind, detail: err.detail });
        await fail(AI_ERROR_TEXTS[err.kind]);
      } else {
        // Never err.message: it may carry the provider's text.
        log("order confirmation: AI interpretation crashed", { confirmation: row.confirmationNumber, error: (err as Error)?.name });
        await fail(AI_ERROR_TEXTS.unexpected).catch(() => {});
      }
    }
  }

  // Automatic AI (läge Automatiskt när reglerna inte räcker): after the
  // rules, when they were not enough — an image, a PDF without a text layer,
  // or no delivery date or no order found. Never twice on the same file.
  async function automaticAiFor(id: string, mail: { authenticatedDomains: string[] } | undefined): Promise<void> {
    const row = await repo.findById(id);
    if (!row || !ALLOWED_FROM.interpret.includes(row.status) || row.interpretedBy === "ai") return;
    const config = await settings.read();
    if (config.orderConfirmationAiMode !== "fallback" || config.aiApiKey === null) return;
    const result = parseResult(row.result);
    const rulesEnough =
      row.contentType === "application/pdf" &&
      row.hasTextLayer === true &&
      result !== null &&
      result.deliveryDate.value !== null &&
      result.purchaseOrderId.value !== null;
    if (rulesEnough) return;
    // An e-mailed confirmation only when the sender passes avsändarregeln
    // (the letter's authenticated domains from the e-mail job).
    if (row.source === "email") {
      const known = identities.knownSenderAddresses ? await identities.knownSenderAddresses() : { suppliers: [], users: [] };
      if (!mail || !senderAllowsAutomaticAi(row.emailFrom, known, mail.authenticatedDomains)) return;
    }
    await runAi(id, "automatic");
  }

  async function runRules(id: string) {
    const confirmation = await repo.findWithData(id);
    if (!confirmation || !ALLOWED_FROM.interpret.includes(confirmation.status)) return null;
    const write = (result: OrderConfirmationResult, file: { hasTextLayer: boolean | null; pageCount: number | null }, interpreted = true) =>
      repo.writeResult(id, { result, interpretedBy: interpreted ? "rules" : null, ...file, interpreted });
    if (confirmation.contentType !== "application/pdf") {
      const result = await postProcess(emptyOrderConfirmationResult([TEXTS.image]), [], confirmation.purchaseOrderId);
      return write(result, { hasTextLayer: null, pageCount: null });
    }
    let text: PdfText;
    try {
      text = await extract(confirmation.data);
    } catch (err) {
      if (!(err instanceof PdfUnreadableError)) log("order confirmation: text extraction failed", { confirmation: confirmation.confirmationNumber, error: (err as Error)?.name });
      const result = await postProcess(emptyOrderConfirmationResult([TEXTS.unreadable]), [], confirmation.purchaseOrderId);
      return write(result, { hasTextLayer: null, pageCount: null }, false);
    }
    const textLayer = hasTextLayer(text);
    const lines = allLines(text);
    const [companyId, suppliers] = await Promise.all([companyIdentity(), identities.supplierIdentities()]);
    const interpreted = textLayer
      ? interpretOrderConfirmationRules({ lines, company: companyId, suppliers, today: today() })
      : emptyOrderConfirmationResult([TEXTS.noTextLayer]);
    if (text.truncated) interpreted.checks.push(`PDF:en har ${text.pageCount} sidor — bara de ${PDF_MAX_PAGES} första lästes`);
    const result = await postProcess(interpreted, textLayer ? lines : [], confirmation.purchaseOrderId);
    return write(result, { hasTextLayer: textLayer, pageCount: text.pageCount });
  }

  function listRow(row: NonNullable<Awaited<ReturnType<OrderConfirmationRepository["listRow"]>>>) {
    const result = parseResult(row.result);
    const { result: _raw, ...rest } = row;
    return {
      ...rest,
      supplierOrderNumber: result?.supplierOrderNumber.value ?? null,
      deliveryDate: result?.deliveryDate.value ?? null,
    };
  }

  const service = {
    async list(query: ListOrderConfirmationsQuery) {
      const page = await repo.list(query);
      return { rows: page.rows.map(listRow), total: page.total };
    },

    // The confirmation, its proposal and — for the review page — the order
    // it is about (the chosen one via `purchaseOrderId`, else the linked or
    // proposed one) with its rows in the row's unit, and the supplier's open
    // orders to choose among.
    async get(id: string, opts: { purchaseOrderId?: string } = {}) {
      const row = await repo.findById(id);
      if (!row) throw new OrderConfirmationNotFoundError(id);
      const result = parseResult(row.result);
      const orderId = opts.purchaseOrderId ?? row.purchaseOrderId ?? result?.purchaseOrderId.value ?? null;
      const order = orderId ? await repo.purchaseOrderBrief(orderId) : null;
      if (opts.purchaseOrderId && !order) throw new PurchaseOrderNotFoundError(opts.purchaseOrderId);
      const supplierId = order?.supplierId ?? result?.supplier.matchedSupplierId ?? null;
      const [rows, candidates] = await Promise.all([
        order ? repo.purchaseOrderRows(order.id, order.supplierId) : Promise.resolve([]),
        supplierId ? repo.openPurchaseOrders(supplierId) : Promise.resolve([]),
      ]);
      const { result: _raw, ...confirmation } = row;
      const config = await settings.read();
      return {
        ...confirmation,
        // Tolka med AI is offered (läge Manuellt or Automatiskt, a key set).
        aiAvailable: config.orderConfirmationAiMode !== "off" && config.aiApiKey !== null,
        result,
        resultOutdated: row.result !== null && result === null,
        purchaseOrder: order,
        purchaseOrderRows: rows.map((r) => displayRow(r, order!.currency)),
        candidates: candidates.map(({ fallbackEligible: _f, ...c }) => c),
      };
    },

    async readFile(id: string) {
      const file = await repo.readFile(id);
      if (!file) throw new OrderConfirmationNotFoundError(id);
      return file;
    },

    // One or several files (the inbox), or the card's one file with its
    // order. A bad file never fails the others: rejected (type, size,
    // content) and duplicates are reported beside the created ones.
    async upload(files: UploadedFile[], opts: { purchaseOrderId?: string }, userId: string | null) {
      let order: Awaited<ReturnType<OrderConfirmationRepository["purchaseOrderBrief"]>> = null;
      if (opts.purchaseOrderId) {
        order = await repo.purchaseOrderBrief(opts.purchaseOrderId);
        if (!order) throw new PurchaseOrderNotFoundError(opts.purchaseOrderId);
        if (!PURCHASE_ORDER_OPEN_STATUSES.includes(order.status)) throw new OrderConfirmationOrderClosedError(order.orderNumber);
      }
      const created: ReturnType<typeof listRow>[] = [];
      const duplicates: { filename: string; existing: ExistingConfirmation }[] = [];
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
          source: order ? "card" : "upload",
          filename: file.filename.slice(0, 255),
          contentType: file.contentType,
          sizeBytes: file.data.length,
          sha256,
          data: file.data,
          purchaseOrderId: order?.id ?? null,
          uploadedBy: userId,
        });
        if (!inserted.ok) {
          duplicates.push({ filename: file.filename, existing: inserted.existing });
          continue;
        }
        await audit.log({
          entityType: "order_confirmation",
          entityId: inserted.confirmation.confirmationNumber,
          action: "received",
          detail: {
            source: order ? "card" : "upload",
            filename: inserted.confirmation.filename,
            sizeBytes: inserted.confirmation.sizeBytes,
            sha256,
            ...(order ? { orderNumber: order.orderNumber } : {}),
          },
          userId,
        });
        try {
          await runRules(inserted.confirmation.id);
        } catch (err) {
          log("order confirmation: interpretation failed", { confirmation: inserted.confirmation.confirmationNumber, error: (err as Error)?.name });
        }
        const row = await repo.listRow(inserted.confirmation.id);
        if (row) created.push(listRow(row));
      }
      return { created, duplicates, rejected };
    },

    // Tolka igen (rules) or Tolka med AI (synchronous, 10–60 s).
    async interpret(id: string, engine: InvoiceScanEngine) {
      const row = await repo.findById(id);
      if (!row) throw new OrderConfirmationNotFoundError(id);
      assertAllowed("interpret", row.status);
      if (engine === "ai") await runAi(id, "manual");
      else await runRules(id);
      return service.get(id);
    },

    // Automatic AI on the created confirmations, one at a time in this
    // process — called by the upload route AFTER the answer is sent. Never
    // throws.
    automaticAi(ids: string[], mail?: { authenticatedDomains: string[] }): Promise<void> {
      const run = automaticQueue.then(async () => {
        for (const id of ids) {
          try {
            await automaticAiFor(id, mail);
          } catch (err) {
            log("order confirmation: automatic AI failed", { error: (err as Error)?.name });
          }
        }
      });
      automaticQueue = run.catch(() => {});
      return run;
    },

    // The e-mail job's new confirmations: the rules, one at a time (a failure
    // never stops the others).
    async interpretReceived(ids: string[]): Promise<void> {
      for (const id of ids) {
        try {
          await runRules(id);
        } catch (err) {
          log("order confirmation: interpretation failed", { id, error: (err as Error)?.name });
        }
      }
    },

    // Bekräfta ordern: the reviewer's choices onto the purchase order in ONE
    // transaction (applyOrderConfirmation), the confirmation marked applied
    // last in it. Quantity and price come in the row's unit and are converted
    // here as the card's Ändra (enteredBaseQuantity/-Price, Avrundning).
    async apply(id: string, input: ApplyOrderConfirmationInput, userId: string | null, opts: { mayWriteStandardCost: boolean }) {
      const row = await repo.findById(id);
      if (!row) throw new OrderConfirmationNotFoundError(id);
      assertAllowed("apply", row.status);
      if (!opts.mayWriteStandardCost && input.rows.some((r) => r.updateStandardCost)) throw new OrderConfirmationStandardCostNotAllowedError();
      const order = await repo.purchaseOrderBrief(input.purchaseOrderId);
      if (!order) throw new PurchaseOrderNotFoundError(input.purchaseOrderId);
      const orderRows = await repo.purchaseOrderRows(order.id, order.supplierId);
      const byId = new Map(orderRows.map((r) => [r.id, r]));
      const rows: OrderConfirmationApplyPlan["rows"] = [];
      for (const change of input.rows) {
        const current = byId.get(change.rowId);
        if (!current) throw new PurchaseOrderRowNotFoundError(change.rowId);
        let quantity: number | undefined;
        if (change.quantity !== undefined) {
          const article = await deps.articles.getArticle(current.articleId);
          quantity = roundUpToMultiple(enteredBaseQuantity(change.quantity, current.unitFactor, Number(current.quantityOrdered)), article?.rounding ?? null);
        }
        rows.push({
          rowId: change.rowId,
          ...(change.confirmedDeliveryDate !== undefined ? { confirmedDeliveryDate: change.confirmedDeliveryDate } : {}),
          ...(quantity !== undefined ? { quantity } : {}),
          ...(change.unitPrice !== undefined ? { unitPrice: enteredBasePrice(change.unitPrice, current.unitFactor, Number(current.unitPrice)) } : {}),
          ...(change.updateSupplierPrice ? { updateSupplierPrice: true } : {}),
          ...(change.updateStandardCost ? { updateStandardCost: true } : {}),
        });
      }
      const result = await deps.applyToOrder(
        order.id,
        {
          ...(input.supplierOrderNumber !== undefined ? { supplierOrderNumber: input.supplierOrderNumber } : {}),
          ...(input.confirmedDeliveryDate !== undefined ? { confirmedDeliveryDate: input.confirmedDeliveryDate } : {}),
          rows,
          confirm: input.confirm,
        },
        (tx) => repo.markAppliedInTx(tx, id, order.id, userId)
      );
      if (!result.ok) {
        switch (result.reason) {
          case "order_not_found":
            throw new PurchaseOrderNotFoundError(order.id);
          case "invalid_status":
            throw new InvalidStatusTransitionError(`Cannot apply an order confirmation to an order in status "${result.status}"`);
          case "row_not_found":
            throw new PurchaseOrderRowNotFoundError(result.rowId);
          case "quantity_below_received":
            throw new OverReceiptError();
          case "confirmation_not_open":
            throw new InvalidStatusTransitionError("The order confirmation was changed by someone else");
          case "supplier_price_unavailable":
            throw new OrderConfirmationSupplierPriceError(result.blocker, result.rowId);
          case "standard_cost_unavailable":
            throw new OrderConfirmationStandardCostError(result.blocker, result.rowId);
        }
      }
      await audit.log({
        entityType: "purchase_order",
        entityId: result.orderNumber,
        action: "order_confirmation_applied",
        detail: {
          confirmationNumber: row.confirmationNumber,
          statusBefore: result.statusBefore,
          status: result.status,
          ...(result.header.before.supplierOrderNumber !== result.header.after.supplierOrderNumber
            ? { supplierOrderNumber: { before: result.header.before.supplierOrderNumber, after: result.header.after.supplierOrderNumber } }
            : {}),
          ...(result.header.before.confirmedDeliveryDate !== result.header.after.confirmedDeliveryDate
            ? { confirmedDeliveryDate: { before: result.header.before.confirmedDeliveryDate, after: result.header.after.confirmedDeliveryDate } }
            : {}),
          ...(result.rows.length > 0 ? { rows: result.rows.map(({ rowId: _r, ...rest }) => rest) } : {}),
          ...(result.filled.rows.length > 0 ? { filledRows: result.filled.rows } : {}),
          ...(result.revisionBumped ? { revisionBumped: true } : {}),
          ...(result.supplierPrices.length > 0 ? { supplierPrices: result.supplierPrices } : {}),
          ...(result.standardCosts.length > 0 ? { standardCosts: result.standardCosts } : {}),
        },
        userId,
      });
      await audit.log({
        entityType: "order_confirmation",
        entityId: row.confirmationNumber,
        action: "applied",
        detail: { orderNumber: result.orderNumber },
        userId,
      });
      return service.get(id);
    },

    async reject(id: string, reason: string, userId: string | null) {
      const row = await repo.findById(id);
      if (!row) throw new OrderConfirmationNotFoundError(id);
      assertAllowed("reject", row.status);
      const rejected = await repo.reject(id, reason, userId);
      if (!rejected) throw new InvalidStatusTransitionError("The order confirmation was changed by someone else");
      await audit.log({ entityType: "order_confirmation", entityId: row.confirmationNumber, action: "rejected", detail: { reason }, userId });
      return service.get(id);
    },

    async restore(id: string, userId: string | null) {
      const row = await repo.findById(id);
      if (!row) throw new OrderConfirmationNotFoundError(id);
      assertAllowed("restore", row.status);
      const restored = await repo.restore(id);
      if (!restored.ok) {
        if (restored.reason === "duplicate") throw new OrderConfirmationDuplicateError(restored.existing);
        throw new InvalidStatusTransitionError("The order confirmation was changed by someone else");
      }
      await audit.log({ entityType: "order_confirmation", entityId: row.confirmationNumber, action: "restored", detail: null, userId });
      return service.get(id);
    },

    async remove(id: string, userId: string | null) {
      const row = await repo.findById(id);
      if (!row) throw new OrderConfirmationNotFoundError(id);
      assertAllowed("delete", row.status);
      const deleted = await repo.deleteRejected(id);
      if (!deleted) throw new InvalidStatusTransitionError("The order confirmation was changed by someone else");
      await audit.log({
        entityType: "order_confirmation",
        entityId: deleted.confirmationNumber,
        action: "deleted",
        detail: { filename: deleted.filename, sha256: deleted.sha256, reason: deleted.rejectedReason },
        userId,
      });
    },

  };
  return service;
}

export type OrderConfirmationService = ReturnType<typeof createOrderConfirmationService>;
