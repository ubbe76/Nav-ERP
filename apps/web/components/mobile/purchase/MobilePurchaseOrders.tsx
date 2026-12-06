"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { apiFetch } from "../../../lib/api";
import { stockholmToday } from "../../../lib/date";
import { useAfterApiWrite, useAtSectionRoot, useOpenId } from "../MobileSplit";
import { apiErrorMessage } from "../../../lib/errorMessages";
import { COVERAGE_STATUSES } from "../../../lib/purchaseCoverage";
import { PURCHASE_ORDER_STATUS_PILL, type Paged, type PurchaseOrder } from "../../../lib/types";
import { useCan } from "../../PermissionsProvider";
import { StatusPill } from "../../ui/StatusPill";
import { MobileNotice, MobileScreen } from "../MobileScreen";
import frame from "../Mobile.module.css";
import { MOBILE_PURCHASE_ORDERS, mobilePurchaseOrderHref, SUPPLIER_CONFIRMATION_LABEL } from "./labels";
import styles from "./MobilePurchase.module.css";

// The list's three views. Öppna = the open statuses (the same set the desktop
// card and the coverage read), Sena = the desktop list's Sen filter
// (?status=late — the start screen's Sena inköpsorder opens it), Alla = every
// order, finished ones too.
export type MobilePurchaseFilter = "open" | "late" | "all";

const FILTERS: readonly { key: MobilePurchaseFilter; label: string }[] = [
  { key: "open", label: "Öppna" },
  { key: "late", label: "Sena" },
  { key: "all", label: "Alla" },
];

const PAGE = 25;

function listPath(filter: MobilePurchaseFilter, search: string, offset: number): string {
  const params = new URLSearchParams();
  if (filter === "open") params.set("status", [...COVERAGE_STATUSES].join(","));
  if (filter === "late") params.set("status", "late");
  if (search) params.set("search", search);
  // What comes first: the next delivery for what is still to come, the
  // newest order when everything is listed.
  params.set("sort", filter === "all" ? "-orderNumber" : "delivery");
  params.set("limit", String(PAGE));
  params.set("offset", String(offset));
  return `/api/v1/purchase-orders?${params.toString()}`;
}

// Inköpsorder in the mobile part: search, Öppna / Sena / Alla and one card
// per order. The rows are read from the same list endpoint as the desktop
// list; the filter and the search are kept in the address, so Tillbaka from
// an order comes back to the same list.
// Rendered by the section's layout (MobileSplit — beside the order on a
// tablet), so the start is read from the address here: ?status=late (the
// start screen's Sena inköpsorder) opens Sena, ?status=all Alla, anything
// else Öppna; ?search= the search.
export function MobilePurchaseOrders() {
  const params = useSearchParams();
  const [initialFilter] = useState<MobilePurchaseFilter>(() => {
    const status = params.get("status");
    return status === "late" ? "late" : status === "all" ? "all" : "open";
  });
  const [initialSearch] = useState(() => params.get("search") ?? "");
  const [today] = useState(() => stockholmToday());
  const canWrite = useCan()(["inkop"]);
  const [filter, setFilter] = useState(initialFilter);
  const [searchText, setSearchText] = useState(initialSearch);
  const [search, setSearch] = useState(initialSearch.trim());
  const [rows, setRows] = useState<PurchaseOrder[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestSeq = useRef(0);
  // A change made through the API (an order sent, received): read again.
  const [reloads, setReloads] = useState(0);
  useAfterApiWrite(() => setReloads((n) => n + 1));
  // The address follows the list while it is the page shown — beside an
  // open order (a tablet, MobileSplit) it would close the order.
  const atRoot = useAtSectionRoot(MOBILE_PURCHASE_ORDERS);
  // The order open beside the list (a tablet) is marked.
  const openId = useOpenId(MOBILE_PURCHASE_ORDERS);

  // The search follows the field after a short pause.
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchText.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    apiFetch<Paged<PurchaseOrder>>(listPath(filter, search, 0))
      .then((page) => {
        if (seq !== requestSeq.current) return;
        setRows(page.rows);
        setTotal(page.total);
      })
      .catch((err) => {
        if (seq !== requestSeq.current) return;
        setRows([]);
        setTotal(null);
        setError(apiErrorMessage(err, "Kunde inte läsa inköpsordrarna"));
      })
      .finally(() => {
        if (seq === requestSeq.current) setLoading(false);
      });
    // The address says what the list shows (no navigation — only the entry
    // Tillbaka returns to).
    const params = new URLSearchParams();
    if (filter === "late") params.set("status", "late");
    if (filter === "all") params.set("status", "all");
    if (search) params.set("search", search);
    const query = params.toString();
    if (atRoot) window.history.replaceState(window.history.state, "", query ? `${MOBILE_PURCHASE_ORDERS}?${query}` : MOBILE_PURCHASE_ORDERS);
  }, [filter, search, reloads, atRoot]);

  function loadMore() {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    apiFetch<Paged<PurchaseOrder>>(listPath(filter, search, rows.length))
      .then((page) => {
        if (seq !== requestSeq.current) return;
        // An order created meanwhile shifts the window: never the same order twice.
        setRows((prev) => [...prev, ...page.rows.filter((r) => !prev.some((p) => p.id === r.id))]);
        setTotal(page.total);
      })
      .catch((err) => {
        if (seq === requestSeq.current) setError(apiErrorMessage(err, "Kunde inte läsa fler inköpsordrar"));
      })
      .finally(() => {
        if (seq === requestSeq.current) setLoading(false);
      });
  }

  return (
    <MobileScreen
      title="Inköpsorder"
      subtitle={total !== null ? `${total.toLocaleString("sv-SE")} ${total === 1 ? "order" : "ordrar"}` : undefined}
      back="/mobil"
      bottom={
        canWrite ? (
          <Link href={`${MOBILE_PURCHASE_ORDERS}/ny`} className={frame.primary}>
            + Ny inköpsorder
          </Link>
        ) : undefined
      }
    >
      <input
        className={frame.input}
        type="search"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        aria-label="Sök inköpsorder"
        placeholder="Sök ordernummer eller leverantör…"
        value={searchText}
        onChange={(e) => setSearchText(e.target.value)}
      />

      <div className={frame.segments} role="group" aria-label="Visa">
        {FILTERS.map((f) => (
          <button key={f.key} type="button" className={frame.segment} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
            {f.label}
          </button>
        ))}
      </div>

      {error && <MobileNotice tone="error">{error}</MobileNotice>}

      {rows.map((order) => {
        const pill = PURCHASE_ORDER_STATUS_PILL[order.status];
        const date = order.nextDeliveryDate ?? order.expectedDeliveryDate ?? null;
        const late = order.nextDeliveryDate != null && order.nextDeliveryDate < today;
        const confirmation = order.supplierConfirmation ?? null;
        return (
          <Link
            key={order.id}
            href={mobilePurchaseOrderHref(order.id)}
            className={frame.orderCard}
            aria-current={openId === order.id ? "page" : undefined}
          >
            <span className={styles.cardHead}>
              <span className={frame.orderNumber}>{order.orderNumber}</span>
              <StatusPill status={pill.status} label={pill.label} compact />
            </span>
            <span className={styles.supplier}>{order.supplierName}</span>
            <span className={styles.cardLine}>
              <span className={late ? styles.late : undefined}>{date ? (
                  <>
                    Leverans <span className={frame.nowrap}>{date}</span>
                    {late ? " · Sen" : ""}
                  </>
                ) : (
                  "Inget leveransdatum"
                )}</span>
              {confirmation && (
                <span className={confirmation === "confirmed" ? undefined : styles.unconfirmed}>
                  Bekräftad av leverantör: {SUPPLIER_CONFIRMATION_LABEL[confirmation]}
                </span>
              )}
            </span>
          </Link>
        );
      })}

      {!loading && !error && rows.length === 0 && (
        <p className={frame.empty}>
          {search
            ? "Inga inköpsordrar matchar sökningen"
            : filter === "late"
              ? "Inga sena inköpsordrar"
              : filter === "open"
                ? "Inga öppna inköpsordrar"
                : "Inga inköpsordrar"}
        </p>
      )}
      {loading && rows.length === 0 && <p className={frame.empty}>Läser…</p>}

      {total !== null && rows.length < total && (
        <button type="button" className={`${frame.secondary} ${frame.small}`} disabled={loading} onClick={loadMore}>
          {loading ? "Läser…" : `Visa fler (${rows.length} av ${total.toLocaleString("sv-SE")})`}
        </button>
      )}
    </MobileScreen>
  );
}
