// Arbetsytan sparas (Nav som program 2, förslag 6): a list remembers its
// filter. What the user chose in the list's toolbar is saved per list and
// user (ListColumnsEntry.filter, the address's query without what is not a
// filter), and a list opened without a filter gets it back — on the server
// (listRequest redirects to the address with it, so no unfiltered rows
// flash by) or, for the narrow list beside the card, when it is drawn.
// Pure.
import { SHOW_FINISHED_PARAM } from "./listFilter";

type SearchParams = Record<string, string | string[] | undefined>;

// Never part of a saved filter: the page, the sort (saved on its own), the
// view, the + Ny shortcut — and the search, which is a moment's question,
// not how the list is set up.
const NOT_FILTER = new Set(["page", "sort", "visa", "ny", "search"]);

// The filter part of a list's address, as saved ("" = no filter).
export function filterPart(params: URLSearchParams): string {
  const out = new URLSearchParams();
  for (const [key, value] of params) if (!NOT_FILTER.has(key) && value !== "") out.append(key, value);
  return out.toString();
}

// The list's filter params: the ones its page passes to the API, and Visa
// avslutade.
function isFilterKey(key: string, filterKeys: readonly string[]): boolean {
  return key === SHOW_FINISHED_PARAM || filterKeys.includes(key);
}

// The address to send a list to when it was opened without a filter and
// one is saved: the saved filter (only the list's own filter params — an
// address can never be sent round again) with the rest of the address kept
// (?visa=tabell, ?ny=1). null = leave the address as it is.
export function restoredQuery(sp: SearchParams, saved: string | undefined, filterKeys: readonly string[]): string | null {
  if (!saved) return null;
  const present = Object.entries(sp).some(([key, value]) => (isFilterKey(key, filterKeys) || key === "search") && value !== undefined && value !== "");
  if (present) return null;
  const restored = new URLSearchParams();
  for (const [key, value] of new URLSearchParams(saved)) if (isFilterKey(key, filterKeys) && value !== "") restored.append(key, value);
  if ([...restored.keys()].length === 0) return null;
  for (const [key, value] of Object.entries(sp)) {
    if (typeof value === "string" && value !== "") restored.set(key, value);
  }
  return restored.toString();
}
