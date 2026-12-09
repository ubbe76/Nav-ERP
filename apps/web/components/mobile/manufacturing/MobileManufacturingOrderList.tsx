"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { StatusPill } from "../../ui/StatusPill";
import { MaterialMarks } from "../../manufacturing/MaterialMarks";
import { apiFetch } from "../../../lib/api";
import { apiErrorMessage } from "../../../lib/errorMessages";
import { formatQuantity } from "../../../lib/format";
import {
  MOBILE_MO_ROOT,
  mobileMoListAddress,
  mobileMoListPath,
  type MobileMoView,
} from "../../../lib/mobileManufacturingOrder";
import { MANUFACTURING_ORDER_STATUS_PILL, type ManufacturingOrder, type Paged } from "../../../lib/types";
import { useAfterApiWrite, useAtSectionRoot, useOpenId } from "../MobileSplit";
import { MobileNotice, MobileScreen } from "../MobileScreen";
import styles from "../Mobile.module.css";
import own from "./MobileManufacturingOrder.module.css";

// Tillverkningsorder in the mobile part: search, Öppna / Alla and one card
// per order (lib/mobileManufacturingOrder.ts); Visa fler reads the next page.
// The choice and the search stand in the address, so Tillbaka from an order
// comes back to the same list. Rendered by the section's layout
// (MobileSplit — beside the order on a tablet), so ?visa=alla and ?search=
// are read here: they give the start.
export function MobileManufacturingOrderList() {
  const router = useRouter();
  const params = useSearchParams();
  const [initialView] = useState<MobileMoView>(() => (params.get("visa") === "alla" ? "all" : "open"));
  const [initialSearch] = useState(() => params.get("search") ?? "");
  const [view, setView] = useState<MobileMoView>(initialView);
  const [text, setText] = useState(initialSearch);
  const [search, setSearch] = useState(initialSearch.trim());
  const [rows, setRows] = useState<ManufacturingOrder[] | null>(null);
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
  const atRoot = useAtSectionRoot(MOBILE_MO_ROOT);
  const openId = useOpenId(MOBILE_MO_ROOT);
  const written = useRef(mobileMoListAddress(initialView, initialSearch.trim()));
  useEffect(() => {
    if (!atRoot) return;
    const address = mobileMoListAddress(view, search);
    if (address === written.current) return;
    written.current = address;
    router.replace(address, { scroll: false });
  }, [view, search, router, atRoot]);

  const load = useCallback(async (nextView: MobileMoView, nextSearch: string, offset: number) => {
    const mine = ++request.current;
    if (offset > 0) setLoadingMore(true);
    try {
      const page = await apiFetch<Paged<ManufacturingOrder>>(mobileMoListPath(nextView, nextSearch, offset));
      if (mine !== request.current) return;
      setRows((prev) => (offset > 0 && prev ? [...prev, ...page.rows] : page.rows));
      setTotal(page.total);
      setError(null);
    } catch (err) {
      if (mine === request.current) setError(apiErrorMessage(err, "Kunde inte läsa tillverkningsordrarna"));
    } finally {
      if (mine === request.current) setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    setRows(null);
    void load(view, search, 0);
  }, [view, search, load]);
  // A change made through the API (a report from Rapportera): read again.
  useAfterApiWrite(() => void load(view, search, 0));

  return (
    <MobileScreen title="Tillverkningsorder" back="/mobil" subtitle={rows === null ? "Läser…" : `${total} ${total === 1 ? "order" : "ordrar"}`}>
      <input
        type="search"
        className={styles.input}
        aria-label="Sök tillverkningsorder"
        placeholder="Sök TO-nummer eller artikel"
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
      {rows === null && !error && <p className={styles.muted}>Läser tillverkningsordrar…</p>}
      {rows !== null && rows.length === 0 && (
        <p className={styles.empty}>
          {search ? "Inga tillverkningsordrar matchar sökningen." : view === "open" ? "Inga öppna tillverkningsordrar." : "Inga tillverkningsordrar."}
        </p>
      )}

      {rows?.map((order) => {
        const pill = MANUFACTURING_ORDER_STATUS_PILL[order.status];
        const unit = order.articleUnitCode ?? "st";
        const received = Number(order.quantityReceived);
        return (
          <Link
            key={order.id}
            href={`${MOBILE_MO_ROOT}/${order.id}`}
            className={styles.orderCard}
            aria-current={openId === order.id ? "page" : undefined}
          >
            <span className={styles.cardTitleRow}>
              <span className={`${styles.orderNumber} ${own.number}`}>{order.orderNumber}</span>
              <span className={own.pills}>
                {order.late && <StatusPill status="delayed" label="Sen" compact />}
                {order.componentLate && <StatusPill status="delayed" label="Halvfabrikat sent" compact />}
                <MaterialMarks materialLate={order.materialLate} materialMissing={order.materialMissing} />
                {pill && <StatusPill status={pill.status} label={pill.label} compact />}
              </span>
            </span>
            <span className={own.article}>
              {order.articleNumber} {order.articleName}
            </span>
            <span className={styles.muted}>
              {formatQuantity(order.quantity)} {unit}
              {received > 0 && ` · inlevererat ${formatQuantity(received)}`}
              {" · "}
              {order.dueDate ? (
                <>
                  Färdig <span className={styles.nowrap}>{order.dueDate}</span>
                </>
              ) : (
                "Inget färdigdatum"
              )}
              {order.salesOrder && ` · ${order.salesOrder.orderNumber} ${order.salesOrder.customerName}`}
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
