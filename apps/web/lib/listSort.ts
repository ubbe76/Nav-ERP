// Sortering (Nav som program 2, förslag 4): a list sorts on a column when
// its header is clicked — ascending, the next click descending, a third back
// to the list's own order. The sort lives in the address (?sort=key or
// ?sort=-key, as the API takes it; ?sort=standard = the list's own order
// chosen) and is saved per list (ListColumnsEntry.sort) for the next visit,
// which the server page reads when the address has none (listRequest). Pure.

// Mirrors LIST_SORT_PATTERN in packages/shared/src/list.ts.
export const LIST_SORT_PATTERN = /^-?[a-zA-Z][a-zA-Z0-9]{0,39}$/;
// The address's "the list's own order" — wins over a saved sort.
export const STANDARD_SORT = "standard";

export interface ListSort {
  // The sort in force ("orderNumber", "-date"), null = the list's own order.
  value: string | null;
  onSort: (sortKey: string) => void;
}

export function isSortValue(raw: unknown): raw is string {
  return typeof raw === "string" && raw !== STANDARD_SORT && LIST_SORT_PATTERN.test(raw);
}

export function sortDirection(value: string | null, sortKey: string): "asc" | "desc" | null {
  if (value === sortKey) return "asc";
  if (value === `-${sortKey}`) return "desc";
  return null;
}

// The sort after a click on a column: ascending → descending → own order.
export function nextSort(value: string | null, sortKey: string): string | null {
  const direction = sortDirection(value, sortKey);
  if (direction === null) return sortKey;
  if (direction === "asc") return `-${sortKey}`;
  return null;
}

// The sort in force: the address's (standard = none), else the saved one.
export function effectiveSort(addressSort: string | null | undefined, saved: string | null | undefined): string | null {
  if (addressSort === STANDARD_SORT) return null;
  if (isSortValue(addressSort)) return addressSort;
  return isSortValue(saved) ? saved : null;
}
