import { z } from "zod";
import { INT4_MAX } from "./coerce.js";

// Shared shape for paginated register listings: every unbounded list endpoint
// takes search/limit/offset and answers with { rows, total }. The max limit is
// deliberately generous (1000) because form dropdowns fetch "everything" with
// ?limit=1000 until searchable pickers exist.
export const listQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(50),
  offset: z.coerce.number().int().min(0).max(INT4_MAX).default(0),
});
export type ListQuery = z.infer<typeof listQuerySchema>;

// Sortering (Nav som program 2, förslag 4): a list sorts on one of its own
// columns — `sort=<key>` ascending, `sort=-<key>` descending. Each list
// names the keys it takes (sortParam) and its repository maps each key to
// the expression it sorts by (listSortOrder in the API); an unknown key is a
// 400. Absent = the list's own order. The web saves the choice per list
// (ListColumnsEntry.sort, same pattern).
export const LIST_SORT_PATTERN = /^-?[a-zA-Z][a-zA-Z0-9]{0,39}$/;
export type SortValue<K extends string> = K | `-${K}`;
export function sortParam<const K extends readonly [string, ...string[]]>(keys: K) {
  const values = [...keys, ...keys.map((k) => `-${k}`)] as unknown as readonly [SortValue<K[number]>, ...SortValue<K[number]>[]];
  return z.enum(values).optional();
}
export interface ListSortChoice<K extends string> {
  key: K;
  desc: boolean;
}
export function parseSort<K extends string>(value: SortValue<K> | undefined): ListSortChoice<K> | null {
  if (!value) return null;
  return value.startsWith("-") ? { key: value.slice(1) as K, desc: true } : { key: value as K, desc: false };
}

export interface Paged<T> {
  rows: T[];
  total: number;
}

// Escapes ILIKE wildcards in a user-supplied term and wraps it in %...% for
// contains-matching (Postgres' default escape char is backslash).
export function ilikePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

// `?ids=<uuid>,<uuid>` for endpoints that act on a handful of records at
// once — the batch PDF routes (GET /purchase-orders/pdf?ids=…). Capped so a
// URL never carries an unbounded list; the behovsberäkning creates at most a
// few dozen orders per run.
export const idListQuerySchema = z.object({
  ids: z
    .string()
    .transform((raw) => raw.split(",").map((p) => p.trim()).filter((p) => p !== ""))
    .pipe(z.array(z.string().uuid()).min(1).max(100)),
});
export type IdListQuery = z.infer<typeof idListQuerySchema>;

// Comma-separated status query param ("draft,released") -> validated array.
// Empty/absent means no status filter. Pass a zod enum's `.options`.
export function statusListParam<T extends readonly [string, ...string[]]>(values: T) {
  return z
    .string()
    .optional()
    .transform((raw, ctx) => {
      if (raw === undefined || raw.trim() === "") return undefined;
      const parts = raw.split(",").map((p) => p.trim()).filter((p) => p !== "");
      const invalid = parts.filter((p) => !(values as readonly string[]).includes(p));
      if (invalid.length > 0) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Invalid status: ${invalid.join(", ")}` });
        return z.NEVER;
      }
      return parts as T[number][];
    });
}

// The order lists' (kund-, inköps- and tillverkningsorder) status filter also
// takes "late" — Sen, derived when the list is read by the same rule as
// Aviseringarna, never a stored status. The TO list also takes
// "component_late" — Halvfabrikat sent (pegging #9) — and the kundorder list
// "delivery_risk" — Leverans i fara (leveransläget), and the inköpsorder list
// "need_late" — Kommer för sent för behovet (Till på IO:n, KO → TO → inköp
// etapp 3), all derived the same way. splitLateFilter separates the pseudo statuses from the real ones;
// given together, all apply. A list that does not take a pseudo status never
// sees it (its schema refuses the value) and ignores the flag.
export const LATE_FILTER = "late";
export const COMPONENT_LATE_FILTER = "component_late";
export const DELIVERY_RISK_FILTER = "delivery_risk";
export const NEED_LATE_FILTER = "need_late";
type PseudoStatus = typeof LATE_FILTER | typeof COMPONENT_LATE_FILTER | typeof DELIVERY_RISK_FILTER | typeof NEED_LATE_FILTER;
const PSEUDO_STATUSES: ReadonlySet<string> = new Set([LATE_FILTER, COMPONENT_LATE_FILTER, DELIVERY_RISK_FILTER, NEED_LATE_FILTER]);
export function orderStatusListParam<T extends readonly [string, ...string[]]>(values: T) {
  return statusListParam([...values, LATE_FILTER] as unknown as readonly [T[number] | typeof LATE_FILTER, ...(T[number] | typeof LATE_FILTER)[]]);
}
// The TO list: the real statuses plus Sen and Halvfabrikat sent.
export function manufacturingOrderStatusListParam<T extends readonly [string, ...string[]]>(values: T) {
  type Value = T[number] | typeof LATE_FILTER | typeof COMPONENT_LATE_FILTER;
  return statusListParam([...values, LATE_FILTER, COMPONENT_LATE_FILTER] as unknown as readonly [Value, ...Value[]]);
}
// The kundorder list: the real statuses plus Sen and Leverans i fara.
export function salesOrderStatusListParam<T extends readonly [string, ...string[]]>(values: T) {
  type Value = T[number] | typeof LATE_FILTER | typeof DELIVERY_RISK_FILTER;
  return statusListParam([...values, LATE_FILTER, DELIVERY_RISK_FILTER] as unknown as readonly [Value, ...Value[]]);
}
// The inköpsorder list: the real statuses plus Sen and Kommer för sent för behovet.
export function purchaseOrderStatusListParam<T extends readonly [string, ...string[]]>(values: T) {
  type Value = T[number] | typeof LATE_FILTER | typeof NEED_LATE_FILTER;
  return statusListParam([...values, LATE_FILTER, NEED_LATE_FILTER] as unknown as readonly [Value, ...Value[]]);
}
export function splitLateFilter<S extends string>(
  status: readonly (S | PseudoStatus)[] | undefined
): { statuses: S[] | undefined; late: boolean; componentLate: boolean; deliveryRisk: boolean; needLate: boolean } {
  if (!status) return { statuses: undefined, late: false, componentLate: false, deliveryRisk: false, needLate: false };
  const statuses = status.filter((s): s is S => !PSEUDO_STATUSES.has(s));
  return {
    statuses: statuses.length > 0 ? statuses : undefined,
    late: status.includes(LATE_FILTER),
    componentLate: status.includes(COMPONENT_LATE_FILTER),
    deliveryRisk: status.includes(DELIVERY_RISK_FILTER),
    needLate: status.includes(NEED_LATE_FILTER),
  };
}
