import { localized, toUnitQuantity, type DocumentLanguage } from "@navet/shared";
import { formatQuantity } from "../../mail/service/number-format.js";

// Påminnelse om leverans (2026-12-08, the user's choice: the mail lists the
// rows left to deliver and their dates): the text that replaces {rader} when
// the reminder is sent, on the supplier's language. Pure — the rows as
// listRowsByOrder reads them.

export interface ReminderRow {
  articleNumber: string;
  articleName: string;
  articleNameEn: string | null;
  quantityOrdered: string;
  quantityReceived: string;
  unitFactor: string | null;
  unitCode: string;
  unitCodeEn: string | null;
  expectedDeliveryDate: string | null;
  confirmedDeliveryDate: string | null;
}

export interface ReminderOrderDates {
  expectedDeliveryDate: string | null;
  confirmedDeliveryDate: string | null;
}

const TEXTS: Record<DocumentLanguage, { confirmed: string; requested: string; overdue: string; noDate: string }> = {
  sv: { confirmed: "bekräftat leveransdatum", requested: "önskat leveransdatum", overdue: "försenad", noDate: "inget leveransdatum" },
  en: { confirmed: "confirmed delivery date", requested: "requested delivery date", overdue: "overdue", noDate: "no delivery date" },
};

// The rows with something left to receive (base units, as stored).
export function rowsLeftToDeliver<R extends Pick<ReminderRow, "quantityOrdered" | "quantityReceived">>(rows: R[]): R[] {
  return rows.filter((r) => Number(r.quantityReceived) < Number(r.quantityOrdered));
}

// One line per row: "- 1002 Plåt 2 mm: 40 st, bekräftat leveransdatum
// 2026-12-05 (försenad)". The date is the row's arrival as everywhere else —
// confirmed before requested, the row's own before the order's
// (purchaseRowArrivalDate in planning/repository/effective-dates.ts); a date
// before `today` (the Stockholm day) is marked overdue.
export function reminderRowsText(order: ReminderOrderDates, rows: ReminderRow[], language: DocumentLanguage, today: string): string {
  const t = TEXTS[language];
  return rowsLeftToDeliver(rows)
    .map((row) => {
      const rest = toUnitQuantity(Number(row.quantityOrdered) - Number(row.quantityReceived), row.unitFactor);
      const confirmed = row.confirmedDeliveryDate ?? order.confirmedDeliveryDate;
      const date = confirmed ?? row.expectedDeliveryDate ?? order.expectedDeliveryDate;
      const when = date === null ? t.noDate : `${confirmed ? t.confirmed : t.requested} ${date}${date < today ? ` (${t.overdue})` : ""}`;
      const name = localized(row.articleName, row.articleNameEn, language);
      return `- ${row.articleNumber} ${name}: ${formatQuantity(rest, language)} ${localized(row.unitCode, row.unitCodeEn, language)}, ${when}`;
    })
    .join("\n");
}
