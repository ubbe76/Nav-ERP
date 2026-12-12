// Önskat leveransdatum on offert and kundorder (leveranstid mot kundens datum,
// etapp 3, the user's choice 2026-12-12): Leveransdatum — the date promised —
// follows the customer's wish until another date is chosen (typed, or Använd
// X from Leveranstidskontrollen). The server applies the same rule to a new
// order or row sent without a Leveransdatum (promisedFollowsRequested in
// @navet/shared); a PATCH never does, so the card's forms follow it here and
// send both. Pure — tested from apps/api/test/web-requested-delivery-date.test.ts.

// The Leveransdatum an untouched field shows: the wish, else the customer's
// delivery-day suggestion (Fasta leveransdagar — the order's field only; a
// row has none), else empty.
export function followedDeliveryDate(requested: string, suggestion: string | null | undefined): string {
  return requested || suggestion || "";
}

// A row's Leveransdatum while it follows: its own wish — unless the wish is
// the order's, then empty (the row follows the order's Leveransdatum). Same
// rule as the server's rowPromisedFollowsRequested.
export function rowFollowedDeliveryDate(rowRequested: string, orderRequested: string | null | undefined): string {
  return rowRequested !== "" && rowRequested !== (orderRequested ?? "") ? rowRequested : "";
}

// Emptying Leveransdatum while there is a wish makes it follow the wish again
// (visibly) — an empty field would otherwise be saved as the wish anyway.
// Without a wish an emptied field stays empty (touched).
export function deliveryTouchedAfter(value: string, requested: string): boolean {
  return value !== "" || requested === "";
}

// Does a saved order's (or row's) Leveransdatum still follow its wish? Then a
// new wish on the card moves Leveransdatum with it. An empty Leveransdatum
// follows any wish; one that differs from the wish was chosen.
export function deliveryDateFollowsRequested(saved: { expectedDeliveryDate: string | null; requestedDeliveryDate: string | null }): boolean {
  return saved.expectedDeliveryDate === null || saved.expectedDeliveryDate === saved.requestedDeliveryDate;
}

// The card's question when the wish changes and Leveransdatum does not follow
// it (it was set to another date — typically Använd X from the check): move
// it too, or keep it (Avbryt, as the IO card's Uppdatera raderna).
export function deliveryDateQuestion(current: string, requested: string): string {
  return `Orderns leveransdatum är ${current}. Ska det också ändras till ${requested}? Avbryt behåller ${current}.`;
}
