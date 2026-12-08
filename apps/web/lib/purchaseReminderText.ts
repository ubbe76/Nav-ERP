// Påmind (Påminnelse till leverantören, 2026-12-08): "Påmind 2026-12-08 ·
// leverans" on the card, "2026-12-08 · leverans" in the list — the Stockholm
// day of the latest reminder sent (the API's lastReminder, read from the
// e-mail log).
import { formatStockholmDate } from "./date";
import { PURCHASE_REMINDER_KIND_LABELS } from "./purchaseReminder";

export interface LastReminder {
  at: string;
  kind: "confirmation" | "delivery";
}

export function lastReminderShort(reminder: LastReminder): string {
  return `${formatStockholmDate(reminder.at)} · ${PURCHASE_REMINDER_KIND_LABELS[reminder.kind].toLowerCase()}`;
}

export function lastReminderText(reminder: LastReminder): string {
  return `Påmind ${lastReminderShort(reminder)}`;
}
