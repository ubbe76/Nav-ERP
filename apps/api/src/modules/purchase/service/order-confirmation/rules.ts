import { emptyOrderConfirmationResult, type OrderConfirmationResult } from "@navet/shared";
import type { PdfTextLine } from "../invoice-scan/pdf-text.js";
import {
  findLabelledValue,
  labelPattern,
  matchSupplier,
  parseToken,
  supplierFields,
  type CompanyIdentity,
  type LabelSet,
  type SupplierIdentity,
  type SupplierMatch,
} from "../invoice-scan/rules-interpreter.js";
import { daysBetween, parseDate } from "../invoice-scan/invoice-values.js";
import { isoWeekRange } from "../../../timereport/service/iso-week.js";

// Ordererkännanden — the rules (pure). Spec
// private/superpowers/specs/2026-11-30-ordererkannanden-design.md.
// The invoice scan's parts are reused: the supplier match on identifiers
// (the company's own removed), the label search with word boundaries and the
// value beside or below a label. As for invoices the rules read no rows —
// the AI does (step 3); a header date is enough to confirm the order.

// Our order number on the supplier's paper.
const OUR_ORDER: LabelSet = {
  labels: [
    labelPattern(
      "ert ordernummer|ert ordernr\\.?|er order(?:nr\\.?)?|er beställning|ert beställningsnr\\.?|er best\\.?\\s?nr\\.?|your\\s?order(?:\\s?no\\.?|\\s?number)?|purchase\\s?order(?:\\s?no\\.?)?|po\\s?(?:no|nr|number)\\.?"
    ),
    labelPattern("er referens|your\\s?ref(?:erence)?"),
  ],
};

// The supplier's own number. A cell that says it is OUR number (Er/Ert/Your)
// never answers.
const SUPPLIER_ORDER: LabelSet = {
  labels: [
    labelPattern(
      "ordererkännande\\s?(?:nr\\.?|nummer)?|orderbekräftelse\\s?(?:nr\\.?|nummer)?|order\\s?confirmation\\s?(?:no\\.?|number)?|confirmation\\s?(?:no\\.?|number)"
    ),
    labelPattern("vårt ordernummer|vårt ordernr\\.?|ordernummer|ordernr\\.?|order\\s?no\\.?|order\\s?number"),
  ],
  exclude: /(?<![\p{L}])(?:er|ert|your|kundens|customer)(?![\p{L}])/iu,
};

const CONFIRMATION_DATE: LabelSet = {
  labels: [labelPattern("orderdatum|order\\s?date"), labelPattern("datum|date")],
  exclude: /leverans|delivery|förfall|due|giltig|valid/iu,
};

const DELIVERY: LabelSet = {
  labels: [
    labelPattern(
      "bekräftat leveransdatum|bekräftad leverans|leveransdatum|leveransvecka|beräknad leverans|preliminär leverans|leveranstid|delivery\\s?date|delivery\\s?week|estimated\\s?delivery"
    ),
    labelPattern("leverans|delivery|eta"),
  ],
  exclude: /villkor|terms|adress|address|sätt|method/iu,
};

// --- Weeks ---

// The weeks the year has (52 or 53): week 53 exists when its Thursday is
// still in the year.
function weeksInIsoYear(year: number): number {
  const { monday } = isoWeekRange(year, 53);
  const thursday = new Date(Date.parse(`${monday}T00:00:00Z`) + 3 * 86_400_000);
  return thursday.getUTCFullYear() === year ? 53 : 52;
}

function fridayOf(year: number, week: number): string {
  const { monday } = isoWeekRange(year, week);
  return new Date(Date.parse(`${monday}T00:00:00Z`) + 4 * 86_400_000).toISOString().slice(0, 10);
}

export interface ParsedWeek {
  date: string;
  week: number;
  year: number;
}

// "v. 49", "v49", "vecka 49", "week 49", "wk 49", "v 49 2027", "2026-W49".
// Without a year: this year's week, or next year's when this year's Friday
// is more than half a year back (a confirmation names a coming week).
export function parseDeliveryWeek(text: string, today: string): ParsedWeek | null {
  const iso = /(?<!\d)(\d{4})-?W(\d{1,2})(?!\d)/iu.exec(text);
  const named = /(?<![\p{L}])(?:v(?:ecka)?|w(?:ee)?k|week)\.?\s?(\d{1,2})(?!\d)(?:[\s,/-]+(\d{4})(?!\d))?/iu.exec(text);
  const week = Number(iso ? iso[2] : named?.[1]);
  let year = iso ? Number(iso[1]) : named?.[2] ? Number(named[2]) : null;
  if (!iso && !named) return null;
  if (!Number.isInteger(week) || week < 1) return null;
  if (year === null) {
    const thisYear = Number(today.slice(0, 4));
    year = thisYear;
    if (week <= weeksInIsoYear(thisYear) && daysBetween(fridayOf(thisYear, week), today) > 183) year = thisYear + 1;
  }
  if (week > weeksInIsoYear(year)) return null;
  return { date: fridayOf(year, week), week, year };
}

// A delivery value: a date wins, otherwise a week.
function parseDelivery(today: string) {
  return (text: string): { date: string; week: ParsedWeek | null } | null => {
    const date = parseDate(text);
    if (date) return { date, week: null };
    const week = parseDeliveryWeek(text, today);
    return week ? { date: week.date, week } : null;
  };
}

export interface OrderConfirmationRulesInput {
  lines: PdfTextLine[];
  company: CompanyIdentity;
  suppliers: SupplierIdentity[];
  today: string;
  match?: SupplierMatch;
}

export function interpretOrderConfirmationRules(input: OrderConfirmationRulesInput): OrderConfirmationResult {
  const { lines, company, suppliers, today } = input;
  const result = emptyOrderConfirmationResult();
  const checks: string[] = [];
  const match = input.match ?? matchSupplier(lines, company, suppliers);
  const matched = match.matchedSupplierId ? (suppliers.find((s) => s.id === match.matchedSupplierId) ?? null) : null;
  result.supplier = supplierFields(lines, match, company, matched);
  if (!matched) {
    checks.push(
      match.candidates.length > 1
        ? "Flera leverantörer i registret passar ordererkännandet — välj rätt leverantör"
        : "Ingen leverantör i registret har ordererkännandets organisationsnummer, momsnummer, bankgiro, plusgiro eller IBAN"
    );
  } else if (match.matchedBy === "name") {
    checks.push("Leverantören hittades bara på namnet — kontrollera att det är rätt leverantör");
  }

  const ourOrder = findLabelledValue(lines, OUR_ORDER, parseToken);
  if (ourOrder) result.purchaseOrderReference = { value: ourOrder, confidence: "high", source: "rules" };

  const supplierOrder = findLabelledValue(lines, SUPPLIER_ORDER, parseToken);
  // Our own number in the supplier's field is no supplier number.
  if (supplierOrder && supplierOrder !== ourOrder) {
    result.supplierOrderNumber = { value: supplierOrder, confidence: "high", source: "rules" };
  }

  const date = findLabelledValue(lines, CONFIRMATION_DATE, parseDate);
  if (date) {
    const ok = Math.abs(daysBetween(date, today)) <= 400;
    result.confirmationDate = { value: date, confidence: ok ? "high" : "low", source: "rules" };
    if (!ok) checks.push(`Datumet ${date} ligger mer än 400 dagar från i dag`);
  }

  const delivery = findLabelledValue(lines, DELIVERY, parseDelivery(today));
  if (delivery) {
    // Plausible: from a month back (a late confirmation) up to two years on.
    const offset = daysBetween(today, delivery.date);
    const ok = offset >= -31 && offset <= 730;
    result.deliveryDate = { value: delivery.date, confidence: ok && !delivery.week ? "high" : "low", source: "rules" };
    if (delivery.week) {
      checks.push(`Leveransvecka ${delivery.week.week} ${delivery.week.year} tolkades som fredagen ${delivery.date}`);
    }
    if (!ok) checks.push(`Leveransdatumet ${delivery.date} ligger långt från i dag — kontrollera det`);
  } else {
    checks.push("Inget leveransdatum hittades — fyll i Bekräftat leveransdatum");
  }

  result.checks = checks;
  return result;
}
