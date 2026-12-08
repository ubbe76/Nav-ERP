// Påminnelse till leverantören (2026-12-08, the user: "Skapa en knapp för att
// påminna leverantör på inköpsorder om ordererkännande eller leverans"): when
// a reminder applies — ONE rule for the API (sendReminder) and the web (the
// card's choice, the list's preview). Import-free; apps/web/lib/
// purchaseReminder.ts is a byte-for-byte copy (purchase-reminder.test.ts).
//
// Ordererkännande: a Skickad order — Bekräftad is the supplier's
// acknowledgement, registered with Bekräfta. Leverans: an open order (Skickad,
// Bekräftad, Delvis mottagen) with something left to receive.

export type PurchaseReminderKindValue = "confirmation" | "delivery";
export type PurchaseReminderBlocker = "not-sent" | "not-open" | "nothing-left";

export const PURCHASE_REMINDER_KIND_LABELS: Record<PurchaseReminderKindValue, string> = {
  confirmation: "Ordererkännande",
  delivery: "Leverans",
};

export const PURCHASE_REMINDER_BLOCKER_TEXTS: Record<PurchaseReminderBlocker, string> = {
  "not-sent": "Påminnelse om ordererkännande gäller en skickad order som leverantören inte har bekräftat",
  "not-open": "Påminnelse om leverans gäller en skickad, bekräftad eller delvis mottagen order",
  "nothing-left": "Allt på ordern är mottaget — det finns inget att påminna om",
};

const OPEN_FOR_DELIVERY = ["sent", "confirmed", "partially_received"];

// null = the reminder applies. rowsLeft: the rows with something left to
// receive (the list, which does not know, passes 1 and lets the server say).
export function purchaseReminderBlocker(
  kind: PurchaseReminderKindValue,
  status: string,
  rowsLeft: number
): PurchaseReminderBlocker | null {
  if (kind === "confirmation") return status === "sent" ? null : "not-sent";
  if (!OPEN_FOR_DELIVERY.includes(status)) return "not-open";
  return rowsLeft > 0 ? null : "nothing-left";
}

// The kind a reminder starts on: a Skickad order lacks its acknowledgement,
// a later one its goods.
export function defaultPurchaseReminderKind(status: string): PurchaseReminderKindValue {
  return status === "sent" ? "confirmation" : "delivery";
}
