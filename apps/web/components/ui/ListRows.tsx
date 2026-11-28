"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ApiError, apiFetch } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import { listColumnsKey } from "../../lib/listColumns";
import { effectiveSort, nextSort, STANDARD_SORT, type ListSort } from "../../lib/listSort";
import { appendRows, findListTable, rowWindowOf, withoutSort, withRowWindow } from "../../lib/listTable";
import { publishPageStatus } from "../../lib/pageStatus";
import { useUserPrefs } from "../UserPrefsProvider";
import { Pagination, useListNavigation } from "./ListControls";
import styles from "./ListControls.module.css";

// Listor som fyller fönstret (Nav som program 2, förslag 4). The server page
// renders the list's first rows (listRequest → source); on a computer the
// table then reaches down to the status bar with its own scrollbar and the
// next rows are fetched as it scrolls towards the end — no page buttons.
// The phone and a narrow window keep Pagination. The status bar shows how
// many rows are shown of how many.

// Wide enough for the status bar (StatusBar.module.css hides it ≤1024 px).
const FILL_QUERY = "(min-width: 1025px)";
// Fetch the next rows when the end is this close (px).
const NEAR_END = 480;

export interface ListRowsState<T> {
  rows: T[];
  total: number;
  source: string;
  done: boolean;
  loading: boolean;
  error: string | null;
  loadMore: () => void;
}

type Paged<T> = { rows: T[]; total: number };

// The rows the list shows: the server's first window plus the ones fetched
// since. A new source (a filter, the search, the sort) starts over; the same
// source with new first rows (router.refresh after an edit) fetches the
// rows already scrolled to again, so they are as fresh as the first ones.
export function useListRows<T extends { id: string }>(initial: Paged<T>, source: string): ListRowsState<T> {
  const [more, setMore] = useState<{ source: string; rows: T[] }>({ source, rows: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const extra = more.source === source ? more.rows : [];
  // The rows fetched so far for this source, ahead of the render: a scroll
  // event between a fetch landing and the next render must not fetch the
  // same window again.
  // `exhausted`: a window came back short — the end, even when rows left
  // the list since the first window (paid, converted) and the total is stale.
  const fetched = useRef({ source, count: 0, exhausted: false });
  if (fetched.current.source !== source) fetched.current = { source, count: 0, exhausted: false };
  const rows = useMemo(() => appendRows(initial.rows, extra), [initial.rows, extra]);
  const window0 = rowWindowOf(source);
  const done =
    window0.offset + initial.rows.length + extra.length >= initial.total ||
    initial.rows.length < window0.limit ||
    (more.source === source && fetched.current.exhausted);

  const loadMore = useCallback(() => {
    if (busy.current || done) return;
    busy.current = true;
    setLoading(true);
    setError(null);
    const offset = window0.offset + initial.rows.length + fetched.current.count;
    fetchWindow<T>(source, offset, window0.limit)
      .then((page) => {
        if (fetched.current.source === source) {
          fetched.current.count += page.rows.length;
          if (page.rows.length < window0.limit) fetched.current.exhausted = true;
        }
        setMore((current) => ({ source, rows: appendRows(current.source === source ? current.rows : [], page.rows) }));
      })
      .catch((err) => setError(apiErrorMessage(err, "Kunde inte hämta fler rader.")))
      .finally(() => {
        busy.current = false;
        setLoading(false);
      });
  }, [done, source, window0.offset, window0.limit, initial.rows.length]);

  // router.refresh: the same list, new first rows — the rows fetched since
  // are fetched again in one go (at most 1000).
  const lastInitial = useRef(initial);
  useEffect(() => {
    if (lastInitial.current === initial) return;
    lastInitial.current = initial;
    const count = more.source === source ? more.rows.length : 0;
    if (count === 0) return;
    let cancelled = false;
    fetchWindow<T>(source, window0.offset + initial.rows.length, Math.min(count, 1000))
      .then((page) => {
        if (cancelled) return;
        fetched.current = { source, count: page.rows.length, exhausted: page.rows.length < Math.min(count, 1000) };
        setMore({ source, rows: page.rows });
      })
      .catch(() => {
        if (cancelled) return;
        fetched.current = { source, count: 0, exhausted: false };
        setMore({ source, rows: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [initial]); // eslint-disable-line react-hooks/exhaustive-deps

  return { rows, total: initial.total, source, done, loading, error, loadMore };
}

// A window of the list. A sort the list no longer takes (a saved one, an old
// bookmark — the API answers 400) is dropped rather than leaving the list
// stuck; the server page does the same for the first window (apiGet).
async function fetchWindow<T>(source: string, offset: number, limit: number): Promise<Paged<T>> {
  try {
    return await apiFetch<Paged<T>>(withRowWindow(source, offset, limit));
  } catch (err) {
    const unsorted = withoutSort(source);
    if (unsorted === source || !(err instanceof ApiError) || err.status !== 400) throw err;
    return apiFetch<Paged<T>>(withRowWindow(unsorted, offset, limit));
  }
}

function useFillMode(): boolean {
  const [fill, setFill] = useState(false);
  useEffect(() => {
    const query = window.matchMedia(FILL_QUERY);
    const update = () => setFill(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return fill;
}

// Where Pagination stood: on a computer the list's table fills the window
// and fetches as it scrolls; below that the page buttons as before.
export function ListMore<T>({ list, pageSize }: { list: ListRowsState<T>; pageSize: number }) {
  const fill = useFillMode();
  const { loadMore, done, loading, error } = list;
  const loadMoreRef = useRef(loadMore);
  loadMoreRef.current = loadMore;
  const { params, setPage } = useListNavigation();

  // A page number in the address (a link from the phone, a window made
  // wider) means nothing while the list fills the window: it starts from the
  // top, so the rows before that page are not out of reach.
  const page = params.get("page");
  useEffect(() => {
    if (fill && page !== null && page !== "1") void setPage(1, true);
  }, [fill, page]); // eslint-disable-line react-hooks/exhaustive-deps

  // The status bar: rows shown of the list's total.
  useEffect(() => {
    publishPageStatus({ rows: { shown: list.rows.length, total: list.total } });
  }, [list.rows.length, list.total]);
  useEffect(() => () => publishPageStatus({ rows: null }), []);

  // The table's own scrolling, set up once per list (source): re-done on
  // every fetched window it lost the scroll position (the height was reset
  // for a moment and the browser clamped scrollTop to 0).
  useEffect(() => {
    if (!fill) return;
    const table = findListTable();
    if (!table) return;
    table.setAttribute("data-list-fill", "");
    // Down to the status bar (the frame's, outside a tab's page) with the
    // main column's bottom padding kept.
    function size() {
      if (!table) return;
      const bar = document.querySelector<HTMLElement>("footer[data-app-chrome]");
      const barHeight = bar && bar.offsetParent !== null ? bar.getBoundingClientRect().height : 0;
      const top = table.getBoundingClientRect().top + window.scrollY;
      table.style.maxHeight = `${Math.max(240, Math.floor(window.innerHeight - barHeight - top - 20))}px`;
    }
    function onScroll() {
      if (!table) return;
      if (table.scrollHeight - table.scrollTop - table.clientHeight < NEAR_END) loadMoreRef.current();
    }
    size();
    onScroll();
    const observer = new ResizeObserver(() => {
      size();
      onScroll();
    });
    observer.observe(document.body);
    window.addEventListener("resize", size);
    table.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", size);
      table.removeEventListener("scroll", onScroll);
      table.removeAttribute("data-list-fill");
      table.style.maxHeight = "";
    };
  }, [fill, list.source]);

  // A window landed: still short of the end (a short window, a tall
  // screen) — fetch the next one.
  useEffect(() => {
    if (!fill || done) return;
    const table = findListTable();
    if (table && table.scrollHeight - table.scrollTop - table.clientHeight < NEAR_END) loadMoreRef.current();
  }, [fill, done, list.rows.length]);

  if (!fill) return <Pagination total={list.total} pageSize={pageSize} />;
  if (error) {
    return (
      <p className={styles.moreStatus} role="alert">
        {error}{" "}
        <button type="button" className={styles.moreRetry} onClick={loadMore}>
          Försök igen
        </button>
      </p>
    );
  }
  return loading && !done ? <p className={styles.moreStatus}>Hämtar fler rader …</p> : null;
}

// Sortering (förslag 4): the list's sort and the header click — the address
// carries it (the server page fetches by it) and it is saved for the list.
export function useListSort(): ListSort {
  const pathname = usePathname();
  const key = listColumnsKey(pathname);
  const { listColumns, setListColumns } = useUserPrefs();
  const { params, setFilter } = useListNavigation();
  const value = effectiveSort(params.get("sort"), key ? listColumns[key]?.sort : null);
  return {
    value,
    onSort: (sortKey: string) => {
      const next = nextSort(value, sortKey);
      void setFilter("sort", next ?? STANDARD_SORT).then((went) => {
        if (!went || !key) return;
        const { sort: _previous, ...rest } = listColumns[key] ?? { hidden: [], widths: {} };
        setListColumns(key, next ? { ...rest, sort: next } : rest);
      });
    },
  };
}
