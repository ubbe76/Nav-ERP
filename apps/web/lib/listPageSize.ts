import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { restoredQuery } from "./listFilterMemory";
import { withFinishedRule, type MultiFilter } from "./listFilter";
import { apiGet } from "./api";
import { LIST_PAGE_SIZE, listApiQuery, type PageSearchParams } from "./listQuery";
import { effectiveSort } from "./listSort";
import type { ListColumns } from "./listColumns";

interface UserSettingsResponse {
  listPageSize: number;
  hideOnboarding?: boolean;
  listColumns?: ListColumns;
}

// Server-side only (Server Components): the current user's settings
// (GET /me/settings), once per request (React's cache()). null on any error
// — a settings-fetch failure (logged out, API down) must never stop a list
// page from rendering.
const getSettings = cache(async (): Promise<UserSettingsResponse | null> => {
  try {
    const cookieHeader = (await headers()).get("cookie") ?? undefined;
    return await apiGet<UserSettingsResponse>("/api/v1/me/settings", cookieHeader);
  } catch {
    return null;
  }
});

// The user's "Rader per sida" preference, for listApiQuery()/<Pagination pageSize=…>.
export const getListPageSize = cache(async (): Promise<number> => (await getSettings())?.listPageSize ?? LIST_PAGE_SIZE);

// A list page's first request (Nav som program 2, förslag 4): the API path
// with the address's search, filters and page, the user's page size and the
// sort in force — the address's, else the one saved for the list (its
// path, as useListSort saves it). `source` is also what the list's client
// fetches the next rows from (useListRows). `fixed`: params the page always
// sends (the bank files' direction, the article list's withAbc).
// Arbetsytan sparas (förslag 6): a list opened without a filter — none of
// its extraKeys, no search — while one is saved for it is sent to the
// address with the saved filter (lib/listFilterMemory), before anything is
// read. `finished`: the list hides its finished orders (Visa avslutade) —
// applied here, after that check, so the page passes its address as it is.
export async function listRequest(
  listPath: string,
  apiPath: string,
  sp: PageSearchParams,
  extraKeys: string[] = [],
  fixed: Record<string, string> = {},
  options: { finished?: MultiFilter } = {}
): Promise<{ source: string; pageSize: number; sort: string | null }> {
  const settings = await getSettings();
  const restore = restoredQuery(sp, settings?.listColumns?.[listPath]?.filter, extraKeys);
  if (restore !== null) redirect(`${listPath}?${restore}`);
  if (options.finished) sp = withFinishedRule(options.finished, sp);
  const pageSize = settings?.listPageSize ?? LIST_PAGE_SIZE;
  const addressSort = typeof sp.sort === "string" ? sp.sort : null;
  const sort = effectiveSort(addressSort, settings?.listColumns?.[listPath]?.sort);
  const query = new URLSearchParams(listApiQuery(sp, extraKeys, pageSize, sort).slice(1));
  for (const [key, value] of Object.entries(fixed)) query.set(key, value);
  return { source: `${apiPath}?${query.toString()}`, pageSize, sort };
}
