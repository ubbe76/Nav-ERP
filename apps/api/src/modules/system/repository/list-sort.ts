import { sql, type AnyColumn, type SQL } from "drizzle-orm";
import { parseSort, type SortValue } from "@navet/shared";

// Sortering (Nav som program 2, förslag 4): a list's `sort` (sortParam in
// shared list.ts) as its ORDER BY. Each repository maps its keys to what
// they sort by — a column, a joined column or a derived expression (one or
// more, for a key that sorts like two columns). Empty values go last both
// ways; rows with equal values keep the list's own order (fallback) and
// then the row id, so they always come in one order and a list read in
// pages (fetch-on-scroll, limit/offset) never shows a row twice or skips
// one. No sort = the list's own order, unchanged.
export type SortExpression = AnyColumn | SQL;

export function listSortOrder<K extends string>(
  value: SortValue<K> | undefined,
  columns: Record<K, SortExpression | readonly SortExpression[]>,
  fallback: readonly SQL[],
  tieBreaker: AnyColumn
): SQL[] {
  const choice = parseSort(value);
  if (!choice) return [...fallback];
  const mapped = columns[choice.key];
  const expressions = Array.isArray(mapped) ? (mapped as readonly SortExpression[]) : [mapped as SortExpression];
  const direction = choice.desc ? sql`desc` : sql`asc`;
  return [...expressions.map((e) => sql`${e} ${direction} nulls last`), ...fallback, sql`${tieBreaker} asc`];
}
