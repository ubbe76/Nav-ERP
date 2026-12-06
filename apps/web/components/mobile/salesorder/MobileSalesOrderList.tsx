"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { StatusPill } from "../../ui/StatusPill";
import { apiFetch } from "../../../lib/api";
import { useAfterApiWrite, useAtSectionRoot, useOpenId } from "../MobileSplit";
import { apiErrorMessage } from "../../../lib/errorMessages";
import { listOutlookMark } from "../../../lib/deliveryRisk";
import { SALES_ORDER_STATUS_PILL, type Paged, type SalesOrder } from "../../../lib/types";
import { MobileNotice, MobileScreen } from "../MobileScreen";
import styles from "../Mobile.module.css";
import own from "./MobileSalesOrder.module.css";

export type SalesOrderView = "open" | "all";

const PAGE = 20;

// The list's query: kundorder only (offerter are not shown in the mobile
// part). Öppna = Bekräftad and Under tillverkning, earliest Nästa
// leveransdatum first and with Leveransläget (Sen, Saknar täckning …) — the
// desktop list's mark; Alla = every kundorder in the list's own order.
function listPath(view: SalesOrderView, search: string, offset: number): string {
  const params = new URLSearchParams({ kind: "order", limit: String(PAGE), offset: String(offset) });
  if (view === "open") {
    params.set("status", "confirmed,in_production");
    params.set("sort", "delivery");
    params.set("withOutlook", "true");
  }
  if (search) params.set("search", search);
  return `/api/v1/sales-orders?${params.toString()}`;
}

function listAddress(view: SalesOrderView, search: string): string {
  const params = new URLSearchParams();
  if (view === "all") params.set("visa", "alla");
  if (search) params.set("search", search);
  const qs = params.toString();
  return qs ? `/mobil/kundorder?${qs}` : "/mobil/kundorder";
}

// Kundorder in the mobile part: search, Öppna / Alla and one card per order;
// Visa fler reads the next page. The choice and the search stand in the
// address, so Tillbaka from an order comes back to the same list.
// Rendered by the section's layout (MobileSplit — beside the order on a
// tablet), so ?visa=alla and ?search= are read here: they give the start.
export function MobileSalesOrderList() {
  const router = useRouter();
  const params = useSearchParams();
  const [initialView] = useState<SalesOrderView>(() => (params.get("visa") === "alla" ? "all" : "open"));
  const [initialSearch] = useState(() => params.get("search") ?? "");
  const [view, setView] = useState<SalesOrderView>(initialView);
  const [text, setText] = useState(initialSearch);
  const [search, setSearch] = useState(initialSearch.trim());
  const [rows, setRows] = useState<SalesOrder[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A late answer for an earlier filter never replaces a newer one.
  const request = useRef(0);

  // The search follows the typing after a pause.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);

  // The address follows the list while it is the page shown — beside an
  // open order (a tablet, MobileSplit) it would close the order.
  const atRoot = useAtSectionRoot("/mobil/kundorder");
  // The order open beside the list (a tablet) is marked.
  const openId = useOpenId("/mobil/kundorder");
  const written = useRef(listAddress(initialView, initialSearch.trim()));
  useEffect(() => {
    if (!atRoot) return;
    const address = listAddress(view, search);
    if (address === written.current) return;
    written.current = address;
    router.replace(address, { scroll: false });
  }, [view, search, router, atRoot]);

  const load = useCallback(async (nextView: SalesOrderView, nextSearch: string, offset: number) => {
    const mine = ++request.current;
    if (offset > 0) setLoadingMore(true);
    try {
      const page = await apiFetch<Paged<SalesOrder>>(listPath(nextView, nextSearch, offset));
      if (mine !== request.current) return;
      setRows((prev) => (offset > 0 && prev ? [...prev, ...page.rows] : page.rows));
      setTotal(page.total);
      setError(null);
    } catch (err) {
      if (mine === request.current) setError(apiErrorMessage(err, "Kunde inte läsa kundordrarna"));
    } finally {
      if (mine === request.current) setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    setRows(null);
    void load(view, search, 0);
  }, [view, search, load]);
  // A change made through the API (an order delivered): read again.
  useAfterApiWrite(() => void load(view, search, 0));

  return (
    <MobileScreen title="Kundorder" back="/mobil" subtitle={rows === null ? "Läser…" : `${total} ${total === 1 ? "order" : "ordrar"}`}>
      <input
        type="search"
        className={styles.input}
        aria-label="Sök kundorder"
        placeholder="Sök ordernummer, kund eller artikel"
        enterKeyHint="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className={styles.segments} role="group" aria-label="Visa">
        <button type="button" className={styles.segment} aria-pressed={view === "open"} onClick={() => setView("open")}>
          Öppna
        </button>
        <button type="button" className={styles.segment} aria-pressed={view === "all"} onClick={() => setView("all")}>
          Alla
        </button>
      </div>

      {error && <MobileNotice tone="error">{error}</MobileNotice>}
      {rows === null && !error && <p className={styles.muted}>Läser kundordrar…</p>}
      {rows !== null && rows.length === 0 && (
        <p className={styles.empty}>
          {search ? "Inga kundordrar matchar sökningen." : view === "open" ? "Inga öppna kundordrar." : "Inga kundordrar."}
        </p>
      )}

      {rows?.map((order) => {
        const pill = SALES_ORDER_STATUS_PILL[order.status];
        const mark = listOutlookMark(order.deliveryOutlook);
        const delivery = order.nextDeliveryDate ?? order.expectedDeliveryDate;
        return (
          <Link
            key={order.id}
            href={`/mobil/kundorder/${order.id}`}
            className={styles.orderCard}
            aria-current={openId === order.id ? "page" : undefined}
          >
            <span className={styles.cardTitleRow}>
              <span className={styles.orderNumber}>{order.orderNumber}</span>
              <span className={own.pills}>
                {mark && <StatusPill status={mark.tone} label={mark.label} compact />}
                {pill && <StatusPill status={pill.status} label={pill.label} compact />}
              </span>
            </span>
            <span className={own.customer}>{order.customerName}</span>
            <span className={styles.muted}>
              {delivery ? (
                <>
                  Leverans <span className={styles.nowrap}>{delivery}</span>
                </>
              ) : (
                "Inget leveransdatum"
              )}
              {order.customerOrderNumber ? ` · Ert ordernr ${order.customerOrderNumber}` : ""}
            </span>
          </Link>
        );
      })}

      {rows !== null && rows.length < total && (
        <button type="button" className={styles.secondary} disabled={loadingMore} onClick={() => void load(view, search, rows.length)}>
          {loadingMore ? "Läser…" : `Visa fler (${total - rows.length} till)`}
        </button>
      )}
    </MobileScreen>
  );
}
