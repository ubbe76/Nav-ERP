import type { InvoiceScanRow } from "@navet/shared";
import { escapeRegExp } from "./rules-interpreter.js";

// Fakturaskanning — IO-matchningen (spec §3.6), only with Matcha mot
// inköpsorder. Pure: the service loads the matched supplier's received
// purchase orders and their rows.

export interface PurchaseOrderCandidate {
  id: string;
  orderNumber: string;
  // Leverantörens ordernummer (0238), null when not filled in.
  supplierOrderNumber: string | null;
  // ISO timestamp — "the latest" among several candidates.
  createdAt: string;
  // May be proposed when the document names no order: the invoice — goods
  // received and not yet fully invoiced (live supplier invoices); the order
  // confirmation — an order still waiting for its confirmation (Utkast,
  // Skickad).
  fallbackEligible: boolean;
}

// Upper case letters and digits only — "IO-1005", "io 1005" and "IO1005"
// compare equal.
export function canon(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

// How the reference names the order: "full" — with the series' own prefix
// ("IO-1005", "io 1005"), or exactly the order's Leverantörens ordernummer
// (the candidates are this supplier's orders, so its own number names one);
// "number" — only the number part ("1005", what a generic label like
// Ordernummer or PO usually carries — the supplier's own order number may be
// the same digits); null — not this order.
function referenceMatch(reference: string, order: PurchaseOrderCandidate, prefix: string): "full" | "number" | null {
  const ref = canon(reference);
  if (ref === "") return null;
  if (order.supplierOrderNumber !== null && canon(order.supplierOrderNumber) === ref) return "full";
  const { orderNumber } = order;
  const full = canon(orderNumber);
  // A reference that IS the order number counts as named with the prefix
  // when the number carries letters at all (a series without prefix gives
  // bare numbers only).
  if (ref === full) return /[A-Z]/.test(full) ? "full" : "number";
  if (prefix !== "" && orderNumber.toUpperCase().startsWith(prefix.toUpperCase())) {
    const numberPart = canon(orderNumber.slice(prefix.length));
    if (ref === numberPart) return "number";
  }
  return null;
}

// Tokens in the text layer that look like a number in the series (the
// prefix, an optional hyphen or space, digits). A series without prefix is
// not searched — bare numbers are everywhere on an invoice.
export function purchaseOrderTokens(lines: string[], prefix: string): string[] {
  const letters = prefix.replace(/[-\s]+$/, "");
  if (letters === "") return [];
  const re = new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(letters)}[-\\s]?(\\d+)(?![A-Za-z0-9])`, "gi");
  const tokens = new Set<string>();
  for (const line of lines) for (const m of line.matchAll(re)) tokens.add(`${letters}${m[1]}`);
  return [...tokens];
}

export interface PurchaseOrderMatch {
  purchaseOrderId: string;
  confidence: "high" | "low";
}

// A unique candidate on the reference (or the text's tokens) ⇒ high when it
// was named with the series' prefix (a token always is) or by its
// Leverantörens ordernummer, low when only the bare number matched; several
// ⇒ low with the latest. No reference and no token, but exactly one
// fallbackEligible order ⇒ low.
export function matchPurchaseOrder(input: {
  reference: string | null;
  tokens: string[];
  orders: PurchaseOrderCandidate[];
  prefix: string;
}): PurchaseOrderMatch | null {
  const latest = (orders: PurchaseOrderCandidate[]) => [...orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]!;
  const wanted = [...(input.reference ? [input.reference] : []), ...input.tokens];
  if (wanted.length > 0) {
    const how = (o: PurchaseOrderCandidate) => {
      const kinds = wanted.map((w) => referenceMatch(w, o, input.prefix));
      return kinds.includes("full") ? "full" : kinds.includes("number") ? "number" : null;
    };
    const hits = input.orders.map((o) => ({ order: o, how: how(o) })).filter((h) => h.how !== null);
    if (hits.length === 1) return { purchaseOrderId: hits[0]!.order.id, confidence: hits[0]!.how === "full" ? "high" : "low" };
    if (hits.length > 1) return { purchaseOrderId: latest(hits.map((h) => h.order)).id, confidence: "low" };
  }
  if (input.reference === null && input.tokens.length === 0) {
    const open = input.orders.filter((o) => o.fallbackEligible);
    if (open.length === 1) return { purchaseOrderId: open[0]!.id, confidence: "low" };
  }
  return null;
}

export interface PurchaseOrderRowCandidate {
  id: string;
  articleId: string;
  articleNumber: string;
  // The supplier's own article number (article_suppliers) for this supplier.
  supplierArticleNumber: string | null;
  unitPrice: number;
  // Inlevererat ej fakturerat.
  openQuantity: number;
}

// Each invoice row against the order's rows, in the order (1) the supplier's
// article number, (2) our article number in the row text, (3) the one row
// with the same quantity and unit price (±1 %). The same article may sit on
// several rows of the order, so among the free rows (1) or (2) match, the
// one whose open quantity equals the invoice row's wins, then one that has
// room for it, then the first. A hit gives articleId + purchaseOrderRowId,
// high when the quantity fits within what is received and not yet invoiced.
// Each order row is matched at most once. A row whose article is already
// known (an e-invoice's buyer item number is our article number) only takes
// a free order row of that article, and keeps its article without a hit —
// it never loses it, and never takes another article's row on quantity and
// price.
// The fields a document row is matched on — an invoice row, or an order
// confirmation row (order-confirmation/ai.ts reuses the matching).
export interface MatchableRow {
  description: string;
  quantity: number | null;
  unitPrice: number | null;
  supplierArticleNumber: string | null;
  articleId?: string | null;
}

export function matchInvoiceRows<R extends MatchableRow>(
  rows: R[],
  orderRows: PurchaseOrderRowCandidate[]
): (R & { articleId: string | null; purchaseOrderRowId: string | null; confidence: "high" | "low" })[] {
  const used = new Set<string>();
  const free = () => orderRows.filter((r) => !used.has(r.id));
  const pick = (candidates: PurchaseOrderRowCandidate[], quantity: number | null) =>
    (quantity === null ? undefined : candidates.find((r) => Math.abs(r.openQuantity - quantity) < 1e-9)) ??
    (quantity === null ? undefined : candidates.find((r) => r.openQuantity >= quantity - 1e-9)) ??
    candidates[0];
  return rows.map((row) => {
    const known = row.articleId ?? null;
    let hit: PurchaseOrderRowCandidate | undefined;
    if (known !== null) {
      hit = pick(free().filter((r) => r.articleId === known), row.quantity);
    } else if (row.supplierArticleNumber) {
      const wanted = canon(row.supplierArticleNumber);
      hit = pick(
        free().filter((r) => r.supplierArticleNumber !== null && canon(r.supplierArticleNumber) === wanted),
        row.quantity
      );
    }
    if (!hit && known === null) {
      hit = pick(
        free().filter((r) =>
          new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(r.articleNumber)}(?![A-Za-z0-9])`, "i").test(row.description)
        ),
        row.quantity
      );
    }
    if (!hit && known === null && row.quantity !== null && row.unitPrice !== null) {
      const same = free().filter(
        (r) =>
          Math.abs(r.openQuantity - row.quantity!) < 1e-9 &&
          r.unitPrice > 0 &&
          Math.abs(r.unitPrice - row.unitPrice!) <= r.unitPrice * 0.01
      );
      if (same.length === 1) hit = same[0];
    }
    if (!hit) return { ...row, articleId: known, purchaseOrderRowId: null, confidence: "low" as const };
    used.add(hit.id);
    const fits = row.quantity !== null && row.quantity <= hit.openQuantity + 1e-9;
    return { ...row, articleId: hit.articleId, purchaseOrderRowId: hit.id, confidence: fits ? ("high" as const) : ("low" as const) };
  });
}
