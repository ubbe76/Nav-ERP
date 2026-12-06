"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ScanInput } from "../../ui/ScanInput";
import { StatusPill } from "../../ui/StatusPill";
import { displayScanCode } from "../../ui/useOrderScan";
import { apiFetch } from "../../../lib/api";
import { apiErrorMessage } from "../../../lib/errorMessages";
import { resolveOrderScan } from "../../../lib/orderScan";
import {
  isLateDelivery,
  MOBILE_DELIVERY_VIEWS,
  mobileDeliveryListQuery,
  type MobileDeliveryView,
} from "../../../lib/mobileDelivery";
import {
  SALES_ORDER_STATUS_PILL,
  type SalesOrder,
  type SalesOrderStatus,
  type ScanResult,
} from "../../../lib/types";
import { MobileNotice, MobileScreen } from "../MobileScreen";
import { useMobileDeliveryList } from "../useMobileDeliveryList";
import { useOpenId } from "../MobileSplit";
import mobile from "../Mobile.module.css";
import styles from "./MobileDelivery.module.css";

const EMPTY_TEXT: Record<MobileDeliveryView, string> = {
  idag: "Inga kundordrar att leverera i dag.",
  veckan: "Inga kundordrar att leverera den här veckan.",
  alla: "Inga ordrar väntar på utleverans.",
};

const deliverablePath = (view: MobileDeliveryView, today: string) => `/api/v1/sales-orders?${mobileDeliveryListQuery(view, today)}`;

// Att leverera: the deliverable customer orders (Försäljning → Utleverans'
// Levererbara ordrar) as cards, I dag / Veckan / Alla (?visa=), and a scan
// field — a KO number opens the order's utleverans. The scan is read with
// the routine's own rule (resolveOrderScan without a chosen order), so it
// answers as Försäljning → Utleverans does. Rendered by the section's
// layout (MobileSplit): beside the order on a tablet.
export function MobileDeliveryList() {
  const router = useRouter();
  const { view, chooseView, today, orders, total } = useMobileDeliveryList<SalesOrder>("/mobil/utleverans", deliverablePath);
  // The order open beside the list (a tablet) is marked.
  const openId = useOpenId("/mobil/utleverans");
  const [message, setMessage] = useState<{
    tone: "warn" | "error";
    text: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const sequence = useRef(0);

  async function onScan(raw: string) {
    const mine = ++sequence.current;
    const code = displayScanCode(raw);
    setLoading(true);
    setMessage(null);
    try {
      const found = await apiFetch<ScanResult>(
        `/api/v1/scan?code=${encodeURIComponent(raw)}`,
      );
      if (mine !== sequence.current) return;
      const intent = resolveOrderScan(found.matches, "salesOrder", null);
      const warn = (text: string) => setMessage({ tone: "warn", text });
      switch (intent.kind) {
        case "order": {
          const m = intent.match;
          if (m.status !== "confirmed" && m.status !== "in_production") {
            warn(
              `${m.orderNumber} kan inte levereras — ${SALES_ORDER_STATUS_PILL[m.status as SalesOrderStatus]?.label ?? m.status}`,
            );
            return;
          }
          router.push(`/mobil/utleverans/${m.id}`);
          return;
        }
        case "wrongKind":
          warn(
            `${code} är en ${intent.match.kind === "purchaseOrder" ? "inköpsorder" : "tillverkningsorder"} — skanna en kundorder`,
          );
          return;
        case "unknown":
          warn(`Ingen träff för ${code}`);
          return;
        default:
          // An article or a lagerplats: they are scanned inside an order.
          warn("Skanna eller välj kundordern först");
          return;
      }
    } catch (err) {
      if (mine === sequence.current)
        setMessage({
          tone: "error",
          text: apiErrorMessage(err, "Kunde inte slå upp koden"),
        });
    } finally {
      if (mine === sequence.current) setLoading(false);
    }
  }

  return (
    <MobileScreen title="Utleverans" subtitle="Att leverera" back="/mobil">
      <div className={styles.scan}>
        <ScanInput
          onScan={(code) => void onScan(code)}
          placeholder="Skanna kundorder…"
        />
        {loading && <p className={mobile.muted}>Söker…</p>}
        {message && (
          <MobileNotice tone={message.tone}>{message.text}</MobileNotice>
        )}
      </div>

      <div className={mobile.segments} role="group" aria-label="Visa">
        {MOBILE_DELIVERY_VIEWS.map((v) => (
          <button
            key={v.key}
            type="button"
            className={mobile.segment}
            aria-pressed={v.key === view}
            onClick={() => chooseView(v.key)}
          >
            {v.label}
          </button>
        ))}
      </div>

      {orders === undefined ? (
        <p className={mobile.muted}>Läser kundordrarna…</p>
      ) : orders === null ? (
        <MobileNotice tone="error">Kunde inte hämta kundordrarna.</MobileNotice>
      ) : orders.length === 0 ? (
        <p className={mobile.empty}>{EMPTY_TEXT[view]}</p>
      ) : (
        <div className={styles.orders}>
          {orders.map((o) => {
            const pill = SALES_ORDER_STATUS_PILL[o.status];
            const late = isLateDelivery(o.nextDeliveryDate, today);
            return (
              <Link
                key={o.id}
                href={`/mobil/utleverans/${o.id}`}
                className={mobile.orderCard}
                aria-current={openId === o.id ? "page" : undefined}
              >
                <span className={styles.orderTop}>
                  <span className={mobile.orderNumber}>{o.orderNumber}</span>
                  <StatusPill status={pill.status} label={pill.label} compact />
                </span>
                <span>{o.customerName}</span>
                <span className={styles.orderMeta}>
                  <span className={late ? styles.late : undefined}>
                    {o.nextDeliveryDate ? (
                      <>
                        Leverans <span className={mobile.nowrap}>{o.nextDeliveryDate.slice(0, 10)}</span>
                      </>
                    ) : (
                      "Inget leveransdatum"
                    )}
                    {late ? " · Sen" : ""}
                  </span>
                  {o.openRowCount != null && (
                    <span>
                      {o.openRowCount} restrad{o.openRowCount === 1 ? "" : "er"}
                    </span>
                  )}
                </span>
              </Link>
            );
          })}
          {total > orders.length && (
            <p className={mobile.muted}>
              Visar {orders.length} av {total} — skanna kundordern för att öppna
              en som inte visas.
            </p>
          )}
        </div>
      )}
    </MobileScreen>
  );
}
