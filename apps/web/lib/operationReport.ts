import { round4 } from "./format";
import { DURATION_HINT, formatDuration, hoursFromDuration, parseDuration } from "./duration";
import { operationProgress } from "./stampSessions";
import type { TerminalOperation, TimeKind } from "./types";

// Rapportera (Tillverkning → Rapportera, 2026-11-24, the user: "en egen rutin
// som är lätt att använda för att manuellt rapportera tillverkningsorder").
// The pure rules of the page: one operation at a time, time and quantities
// together (POST /operation-reports), found in the list of open operations by
// search or scan. The list is the terminal's (GET /terminal/operations).

// Planned / OK / scrapped / remaining of a listed operation.
export function rowProgress(row: TerminalOperation) {
  return operationProgress(row.orderQuantity, row.quantityCompleted, row.quantityScrapped);
}

// Operationen är klar starts ticked when this report's OK brings the
// operation's OK up to the order quantity — the TO card's rule for when an
// operation is done. Ticking it with less is the explicit choice (the rest is
// not made); unticking it with enough keeps the operation open.
export function suggestsDone(row: TerminalOperation, quantityOk: string): boolean {
  const ok = Number(quantityOk);
  if (!Number.isFinite(ok) || ok <= 0) return false;
  const p = rowProgress(row);
  return round4(p.ok + ok) >= p.planned;
}

// Enter in the search field (a scanner ends with Enter): the one operation the
// search leaves, to open straight away — none when it leaves several or none.
export function singleMatch(rows: TerminalOperation[]): TerminalOperation | null {
  return rows.length === 1 ? rows[0]! : null;
}

function quantityText(value: number): string {
  return round4(value).toLocaleString("sv-SE", { maximumFractionDigits: 4 });
}

// What the dialog sent, for the notice.
export interface ReportSummary {
  employeeName: string;
  minutes: number;
  quantityOk: number;
  quantityScrapped: number;
  markedDone: boolean;
}

// The notice after a report: what was reported, and what it did beyond that
// (goods received from the last operation, their serial numbers, the order
// or operation done).
export function reportNotice(
  input: ReportSummary & {
    orderNumber: string;
    sequenceNo: number;
    received: number;
    orderCompleted: boolean;
    receivedSerialNumbers?: string[];
  }
): string {
  const parts = [`${formatDuration(input.minutes)} för ${input.employeeName}`];
  if (input.quantityOk > 0) parts.push(`${quantityText(input.quantityOk)} st OK`);
  if (input.quantityScrapped > 0) parts.push(`${quantityText(input.quantityScrapped)} st kasserat`);
  let text = `Rapporterat på ${input.orderNumber} op ${input.sequenceNo}: ${parts.join(", ")}.`;
  if (input.received > 0) text += ` ${quantityText(input.received)} st levererades in i lager.`;
  if (input.receivedSerialNumbers && input.receivedSerialNumbers.length > 0) {
    text += ` Serienummer: ${input.receivedSerialNumbers.join(", ")}.`;
  }
  if (input.orderCompleted) text += " Ordern är klar.";
  else if (input.markedDone) text += " Operationen är klar.";
  return text;
}

// What POST /operation-reports answers.
export interface OperationReportResult {
  reportId: string;
  received: number;
  orderCompleted: boolean;
  receivedSerialNumbers: string[];
}

// The report form as typed (Tillverkning → Rapportera and the mobile part's
// Rapportera): Tid is tt:mm text, the quantities are the fields' text.
export interface OperationReportFields {
  employeeId: string;
  date: string;
  hours: string;
  kind: TimeKind | "";
  note: string;
  quantityOk: string;
  quantityScrapped: string;
  scrapReasonId: string;
  scrapReason: string;
  markDone: boolean;
}

// The body of POST /operation-reports without allowMaterialShortage, which
// the caller adds per attempt (lib/materialShortage.ts).
export interface OperationReportBody {
  moOperationId: string;
  employeeId: string;
  date: string;
  hours: number | null;
  kind?: TimeKind;
  note?: string;
  quantityOk: number;
  quantityScrapped: number;
  scrapReasonId?: string;
  scrapReason?: string;
  markOperationDone: boolean;
}

// The form checked and turned into the request — or the first thing to fix.
// Typ is sent only with Dela tid i ställ och produktion on and a kind picked;
// a kassation needs a reason: from the register (Kvalitetsorsaker flagged
// Kassation) when the installation has any, else the free text.
export function operationReportRequest(
  operationId: string,
  fields: OperationReportFields,
  context: { employees: { id: string; name: string }[]; timeKindSplit: boolean; reasonRegister: boolean }
): { error: string } | { body: OperationReportBody; summary: ReportSummary } {
  const employee = context.employees.find((emp) => emp.id === fields.employeeId);
  if (!employee) return { error: "Välj anställd" };
  if (fields.date === "") return { error: "Ange datum" };
  const minutes = parseDuration(fields.hours);
  if (minutes === null || minutes <= 0) {
    return { error: minutes === null ? `Tid: ${DURATION_HINT}` : "Ange en tid större än 0:00." };
  }
  const ok = Number(fields.quantityOk) || 0;
  const scrapped = Number(fields.quantityScrapped) || 0;
  if (scrapped > 0 && context.reasonRegister && !fields.scrapReasonId) {
    return { error: "Välj en orsak när kasserat antal är större än 0" };
  }
  if (scrapped > 0 && !context.reasonRegister && !fields.scrapReason.trim()) {
    return { error: "Ange en kassationsorsak när kasserat antal är större än 0" };
  }
  return {
    body: {
      moOperationId: operationId,
      employeeId: fields.employeeId,
      date: fields.date,
      hours: hoursFromDuration(fields.hours),
      ...(context.timeKindSplit && fields.kind ? { kind: fields.kind } : {}),
      note: fields.note.trim() || undefined,
      quantityOk: ok,
      quantityScrapped: scrapped,
      ...(scrapped > 0 && context.reasonRegister ? { scrapReasonId: fields.scrapReasonId } : {}),
      scrapReason: fields.scrapReason.trim() || undefined,
      markOperationDone: fields.markDone,
    },
    summary: { employeeName: employee.name, minutes, quantityOk: ok, quantityScrapped: scrapped, markedDone: fields.markDone },
  };
}

// Ångra on the notice after a report (admin/arbetsledare): the question, and
// the route that backs the report out — the TO card's Ångra rapportering.
export const UNDO_REPORT_QUESTION = "Ångra rapporten? Tiden och antalen tas bort, och materialet läggs tillbaka i lager.";
export const UNDO_REPORT_CONFIRM_LABEL = "Ångra rapporten";
export function undoReportPath(orderId: string, reportId: string): string {
  return `/api/v1/manufacturing-orders/${orderId}/reports/${reportId}/undo`;
}
