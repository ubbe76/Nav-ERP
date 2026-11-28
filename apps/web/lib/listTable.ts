// A list page's table (Nav som program, punkt 4): the first table after the
// list toolbar (ListToolbar's data-list-toolbar) — the one ↑/↓ walk, whose
// rows open their document on a click, that fills the window and fetches
// its next rows as it scrolls (ListMore). Tables on cards and in dialogs are
// not lists.
export function findListTable(doc: Document = document): HTMLElement | null {
  const toolbar = doc.querySelector("main [data-list-toolbar]");
  if (!toolbar) return null;
  return (
    [...doc.querySelectorAll<HTMLElement>("main [data-table]")].find(
      (t) => toolbar.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING
    ) ?? null
  );
}

// The list's rows that lead somewhere (have a link).
export function findListRows(doc: Document = document): HTMLElement[] {
  const table = findListTable(doc);
  if (!table) return [];
  return [...table.querySelectorAll<HTMLElement>(":scope > [data-row]")].filter((row) => row.querySelector("a[href]"));
}

// The API path with another window of rows: the same query, offset/limit
// replaced. The source is what the server page fetched (listRequest).
export function withRowWindow(source: string, offset: number, limit: number): string {
  const [path, query = ""] = source.split("?", 2) as [string, string?];
  const params = new URLSearchParams(query);
  params.set("offset", String(Math.max(0, Math.floor(offset))));
  params.set("limit", String(Math.max(1, Math.min(1000, Math.floor(limit)))));
  return `${path}?${params.toString()}`;
}

// The same request without its sort (the list's own order).
export function withoutSort(source: string): string {
  const [path, query = ""] = source.split("?", 2) as [string, string?];
  const params = new URLSearchParams(query);
  if (!params.has("sort")) return source;
  params.delete("sort");
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

export function rowWindowOf(source: string): { offset: number; limit: number } {
  const params = new URLSearchParams(source.split("?", 2)[1] ?? "");
  const offset = Number.parseInt(params.get("offset") ?? "0", 10);
  const limit = Number.parseInt(params.get("limit") ?? "50", 10);
  return { offset: Number.isFinite(offset) && offset >= 0 ? offset : 0, limit: Number.isFinite(limit) && limit >= 1 ? limit : 50 };
}

// Merges a further window into the rows shown: a row already there (the
// list moved under the fetch) is not shown twice.
export function appendRows<T extends { id: string }>(shown: readonly T[], more: readonly T[]): T[] {
  const seen = new Set(shown.map((r) => r.id));
  return [...shown, ...more.filter((r) => !seen.has(r.id))];
}
