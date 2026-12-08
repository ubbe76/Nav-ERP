"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { apiFetch } from "../../lib/api";
import type { Paged } from "../../lib/types";
import {
  SHOW_FINISHED_PARAM,
  chosenOrAll,
  parseFilterValue,
  effectiveFilterValue,
  filterParamValue,
  groupChosen,
  showsFinished,
  toggleFilterGroup,
  toggleFilterValue,
  visibleOptions,
  withoutFinished,
  type MultiFilter,
} from "../../lib/listFilter";
import { SPLIT_LISTS, type SplitRow } from "./splitLists";
import { useUserPrefs } from "../UserPrefsProvider";
import { listColumnsKey } from "../../lib/listColumns";
import { filterPart } from "../../lib/listFilterMemory";
import { TableIcon, useSetListView } from "./ListViewToggle";
import styles from "./SplitView.module.css";

// Lista och kort (Programramen, steg 2, the user's sketch): the function's
// narrow list on the left — search, quick filters, rows on two lines, "N av
// M", more rows as it scrolls — and the card (or "Välj … i listan") on the
// right. Every card page and the list page in its list view draw one, so the
// list is drawn anew when the card changes: what it showed (rows, search,
// filter, scroll) is kept per list in memory and comes back at once, then
// read again in the background. Narrow screens show the card or the list.

const PAGE = 50;

interface Cached {
  rows: SplitRow[];
  total: number | null;
  search: string;
  // The filter's chosen values (statuses, article types); none = Alla.
  chosen: string[];
  // Visa avslutade (the orders' end statuses hidden until ticked).
  ticked: boolean;
  scrollTop: number;
}

// Per browser tab and list; gone on a reload (the list is read again).
const cache = new Map<string, Cached>();

// renderedAt: when the server drew the card page (Date.now() there). A save
// on the card ends in router.refresh(), which draws the page again with a new
// one — the list then reads its rows again, so a new status or Bekräftad av
// leverantör shows beside the card too, not only after the next card.
export function SplitView({
  list,
  selectedId,
  renderedAt,
  children,
}: {
  list: string;
  selectedId?: string;
  renderedAt?: number;
  children: ReactNode;
}) {
  return (
    <div className={styles.split} data-split-view="" data-selected={selectedId ? "" : undefined}>
      <SplitList list={list} selectedId={selectedId} renderedAt={renderedAt} />
      <div className={styles.detail}>{children}</div>
    </div>
  );
}

export function SplitEmpty({ list }: { list: string }) {
  const config = SPLIT_LISTS[list];
  return <div className={styles.empty}>Välj {config?.noun ?? "en rad"} i listan.</div>;
}

function SplitList({ list, selectedId, renderedAt }: { list: string; selectedId?: string; renderedAt?: number }) {
  const config = SPLIT_LISTS[list]!;
  const saved = cache.get(list);
  // Arbetsytan sparas (förslag 6): the list's saved filter (the same as its
  // table's) when this browser tab has not shown the list yet.
  const prefsKey = listColumnsKey(list);
  const { listColumns, setListFilter } = useUserPrefs();
  const savedFilter = prefsKey ? (listColumns[prefsKey]?.filter ?? "") : "";
  const [search, setSearch] = useState(saved?.search ?? "");
  const [chosen, setChosen] = useState<string[]>(
    () =>
      saved?.chosen ??
      (config.filter ? chosenOrAll(config.filter, parseFilterValue(config.filter, new URLSearchParams(savedFilter).get(config.filter.param) ?? "")) : [])
  );
  const [ticked, setTicked] = useState(() => saved?.ticked ?? new URLSearchParams(savedFilter).get(SHOW_FINISHED_PARAM) === "true");
  const chosenKey = `${chosen.join(",")}|${ticked}`;
  const [rows, setRows] = useState<SplitRow[]>(saved?.rows ?? []);
  const [total, setTotal] = useState<number | null>(saved?.total ?? null);
  // A new search or filter: the rows fade until the new ones are in. A
  // background read (more rows, the refresh on a new card) changes nothing
  // on screen until it lands.
  const [replacing, setReplacing] = useState(false);
  const loading = useRef(false);
  const [failed, setFailed] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  const state = useRef({ rows, total, search, chosen, ticked });
  state.current = { rows, total, search, chosen, ticked };
  const setView = useSetListView();

  // The search and the chosen filter values — `api`: as the API is asked
  // (the finished statuses left out unless shown), otherwise as the table
  // page's address takes them, so Visa som tabell keeps them.
  const listQuery = useCallback(
    ({ search: q, chosen: c, ticked: t }: { search: string; chosen: string[]; ticked: boolean }, api: boolean): [string, string][] => {
      const out: [string, string][] = [];
      if (q.trim()) out.push(["search", q.trim()]);
      const f = config.filter;
      if (!f) return out;
      const value = api ? effectiveFilterValue(f, c, showsFinished(f, c, t)) : filterParamValue(c);
      if (value) out.push([f.param, value]);
      if (!api && t && f.finished) out.push([SHOW_FINISHED_PARAM, "true"]);
      return out;
    },
    [config]
  );

  // A changed filter is saved for the list — its own param and Visa
  // avslutade replaced in the saved one, what the table added kept.
  useEffect(() => {
    const f = config.filter;
    if (!prefsKey || !f) return;
    const next = new URLSearchParams(savedFilter);
    next.delete(f.param);
    next.delete(SHOW_FINISHED_PARAM);
    for (const [key, value] of listQuery({ search: "", chosen, ticked }, false)) next.set(key, value);
    const text = filterPart(next);
    if (text !== savedFilter) void setListFilter(prefsKey, text);
  }, [chosenKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // The scroll position is read while the list is on screen (on unmount the
  // ref is already gone: the last known one stays).
  const remember = useCallback(() => {
    const s = state.current;
    const scrollTop = scroller.current ? scroller.current.scrollTop : (cache.get(list)?.scrollTop ?? 0);
    cache.set(list, { ...s, scrollTop });
  }, [list]);

  // Where the list was: back at once on a new card.
  useLayoutEffect(() => {
    if (saved && scroller.current) scroller.current.scrollTop = saved.scrollTop;
    // The selected row in view, if it is not.
    const row = scroller.current?.querySelector<HTMLElement>("[data-selected]");
    if (row && scroller.current) {
      const box = scroller.current.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      if (r.top < box.top || r.bottom > box.bottom) row.scrollIntoView({ block: "nearest" });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(
    async (offset: number, limit: number, replace = false) => {
      const mine = ++seq.current;
      loading.current = true;
      if (replace) setReplacing(true);
      const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
      for (const [key, value] of listQuery(state.current, true)) params.set(key, value);
      const sep = config.api.includes("?") ? "&" : "?";
      try {
        const page = await apiFetch<Paged<unknown>>(`${config.api}${sep}${params.toString()}`);
        if (mine !== seq.current) return;
        const next = page.rows.map(config.row);
        setRows((current) => (offset === 0 ? next : [...current, ...next.filter((r) => !current.some((c) => c.id === r.id))]));
        setTotal(page.total);
        setFailed(false);
      } catch {
        if (mine === seq.current) setFailed(true);
      } finally {
        if (mine === seq.current) {
          loading.current = false;
          setReplacing(false);
        }
      }
    },
    [config, listQuery]
  );

  // A new search or filter reads the list from the top; the first read on a
  // new card refreshes as many rows as were shown.
  const first = useRef(true);
  useEffect(() => {
    const keep = first.current ? Math.max(PAGE, state.current.rows.length) : PAGE;
    const wasFirst = first.current;
    first.current = false;
    if (!wasFirst && scroller.current) scroller.current.scrollTop = 0;
    const timer = setTimeout(() => void load(0, Math.min(keep, 200), !wasFirst), wasFirst || !search ? 0 : 250);
    return () => clearTimeout(timer);
  }, [search, chosenKey, load]);

  // The card page drawn again (a save on the card): the rows shown read again
  // in the background, as on a new card. The first draw is the effect above.
  const drawnAt = useRef(renderedAt);
  useEffect(() => {
    if (renderedAt === undefined || renderedAt === drawnAt.current) return;
    drawnAt.current = renderedAt;
    void load(0, Math.min(Math.max(PAGE, state.current.rows.length), 200));
  }, [renderedAt, load]);

  // More rows as the end comes into view. The list scrolls on its own beside
  // a card; on a narrow screen it is part of the page (overflow visible), and
  // then the window is what the end comes into — watched against the list
  // itself, the end was always "in view" and every page was read, one after
  // the other, the rows fading with each (2026-11-20, an iPhone).
  useEffect(() => {
    const node = sentinel.current;
    const box = scroller.current;
    if (!node || !box) return;
    const root = getComputedStyle(box).overflowY === "visible" ? null : box;
    const observer = new IntersectionObserver(
      (entries) => {
        const s = state.current;
        if (entries[0]?.isIntersecting && !loading.current && s.total !== null && s.rows.length < s.total) {
          void load(s.rows.length, PAGE);
        }
      },
      { root, rootMargin: "200px" }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [load, rows.length]);

  useEffect(() => remember, [remember]);
  useEffect(() => {
    remember();
  }, [rows, total, search, chosen, ticked, remember]);

  return (
    <aside className={styles.list} aria-label={config.title}>
      <div className={styles.head}>
        <span className={styles.title}>{config.title}</span>
        <button
          type="button"
          className={styles.iconButton}
          onClick={() => setView(list, "table", new URLSearchParams(listQuery(state.current, false)).toString())}
          title="Visa som tabell"
          aria-label="Visa som tabell"
        >
          <TableIcon />
        </button>
        {config.newHref && (
          <Link href={config.newHref} className={styles.iconButton} data-new="" title={config.newLabel} aria-label={config.newLabel}>
            <Plus size={16} strokeWidth={2} aria-hidden="true" />
          </Link>
        )}
      </div>
      <label className={styles.search}>
        <Search size={14} strokeWidth={1.8} aria-hidden="true" />
        <input
          type="search"
          value={search}
          placeholder={config.searchPlaceholder}
          aria-label={config.searchPlaceholder}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      {config.filter && (
        <FilterChips
          filter={config.filter}
          chosen={chosen}
          ticked={ticked}
          onChange={setChosen}
          onTick={(on) => {
            setTicked(on);
            if (!on) setChosen((c) => withoutFinished(config.filter!, c));
          }}
        />
      )}
      <div className={styles.rows} ref={scroller} onScroll={remember} data-pending={replacing || undefined}>
        {rows.map((row) => (
          <Link
            key={row.id}
            href={row.href}
            className={styles.row}
            data-selected={row.id === selectedId || undefined}
            aria-current={row.id === selectedId ? "page" : undefined}
          >
            <span className={styles.primary}>{row.primary}</span>
            {row.amount ? <span className={styles.amount}>{row.amount}</span> : <span />}
            <span className={styles.secondary}>{row.secondary}</span>
            {row.status ? (
              <span className={styles.status} data-tone={row.status.tone}>
                {row.status.label}
              </span>
            ) : (
              <span />
            )}
            {row.note && (
              <span className={styles.rowNote} data-tone={row.note.tone}>
                {row.note.label}
              </span>
            )}
          </Link>
        ))}
        {failed && <p className={styles.note}>Kunde inte läsa listan just nu.</p>}
        {!failed && total === 0 && (
          <p className={styles.note}>
            Inga träffar.
            {config.filter?.finished && !showsFinished(config.filter, chosen, ticked) && " Avslutade ordrar visas med Visa avslutade."}
          </p>
        )}
        <div ref={sentinel} className={styles.sentinel} />
      </div>
      <div className={styles.foot}>{total === null ? "Hämtar…" : `${rows.length} av ${total}`}</div>
    </aside>
  );
}

// Flerval (2026-11-21): Alla clears; a status (or type) chip is chosen on
// its own and several can be; a group (Öppna) chooses all its statuses and
// shows as chosen while they all are; what narrows them (Sen) stands apart,
// after a line — the late ones among the chosen statuses.
function FilterChips({
  filter,
  chosen,
  ticked,
  onChange,
  onTick,
}: {
  filter: MultiFilter;
  chosen: string[];
  ticked: boolean;
  onChange: (next: string[]) => void;
  onTick: (on: boolean) => void;
}) {
  const show = showsFinished(filter, chosen, ticked);
  return (
    <div className={styles.chips} role="group" aria-label="Urval">
      <button type="button" aria-pressed={chosen.length === 0} className={styles.chip} onClick={() => onChange([])}>
        Alla
      </button>
      {filter.groups?.map((group) => (
        <button
          key={group.label}
          type="button"
          aria-pressed={groupChosen(group, chosen) === "all"}
          className={styles.chip}
          onClick={() => onChange(toggleFilterGroup(filter, chosen, group))}
        >
          {group.label}
        </button>
      ))}
      {visibleOptions(filter, show).map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={chosen.includes(option.value)}
          className={styles.chip}
          onClick={() => onChange(toggleFilterValue(filter, chosen, option.value))}
        >
          {option.label}
        </button>
      ))}
      {filter.narrow && filter.narrow.length > 0 && <span className={styles.chipDivider} aria-hidden="true" />}
      {filter.narrow?.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={chosen.includes(option.value)}
          className={styles.chip}
          title={`${option.label} bland de valda statusarna (eller bland alla)`}
          onClick={() => onChange(toggleFilterValue(filter, chosen, option.value))}
        >
          {option.label}
        </button>
      ))}
      {filter.finished && (
        <label className={styles.finishedToggle}>
          <input type="checkbox" checked={show} onChange={(e) => onTick(e.target.checked)} />
          {filter.finished.label}
        </label>
      )}
    </div>
  );
}
