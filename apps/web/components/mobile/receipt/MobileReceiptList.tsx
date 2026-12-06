"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ScanInput } from "../../ui/ScanInput";
import { StatusPill } from "../../ui/StatusPill";
import { displayScanCode, useScanFeedback, useScanQueue } from "../../ui/useOrderScan";
import { RECEIVABLE, articleLabel, receivableOrdersForArticle, type ReceiptArticleMatch } from "../../purchase/useGoodsReceipt";
import { apiErrorMessage } from "../../../lib/errorMessages";
import { resolveOrderScan } from "../../../lib/orderScan";
import { MOBILE_DELIVERY_VIEWS, isLateDelivery, type MobileDeliveryView } from "../../../lib/mobileDelivery";
import { deliveryDateKind, rowsLeftLabel } from "../../../lib/mobileReceiptList";
import { PURCHASE_ORDER_STATUS_PILL, type PurchaseOrder, type PurchaseOrderStatus, type ScanMatch } from "../../../lib/types";
import { MobileNotice, MobileScreen } from "../MobileScreen";
import styles from "../Mobile.module.css";
import own from "./MobileReceipt.module.css";

const ROOT = "/mobil/inleverans";

const EMPTY_TEXT: Record<MobileDeliveryView, string> = {
  idag: "Inga inleveranser väntas i dag.",
  veckan: "Inga inleveranser väntas den här veckan.",
  alla: "Inga ordrar väntar på inleverans.",
};

// Väntas in — the receivable inköpsordrar as cards, and the scan field: an
// inköpsorder opens it; an article opens the order that waits for it (and
// counts the scan there), or lists the orders when there are several. The
// scan rules are the desktop routine's (lib/orderScan.ts).
export function MobileReceiptList({
  orders,
  total,
  filter,
  today,
}: {
  // null = the list could not be read.
  orders: PurchaseOrder[] | null;
  total: number;
  filter: MobileDeliveryView;
  today: string;
}) {
  const router = useRouter();
  const { feedback, ok, warn, clear } = useScanFeedback();
  // An article scanned that several orders wait for: the list narrows to
  // them; `code` is the scan, counted on the order that is picked.
  const [articleOrders, setArticleOrders] = useState<{ article: ReceiptArticleMatch; orders: PurchaseOrder[]; code: string } | null>(null);
  // The codes as scanned (a GS1 code's separators), by what the queue hands on.
  const rawCodes = useRef(new Map<string, string>());

  const orderHref = (id: string, code?: string) => `${ROOT}/${id}${code ? `?scan=${encodeURIComponent(code)}` : ""}`;

  const queueScan = useScanQueue(handleScan, warn);
  function onScan(code: string) {
    rawCodes.current.set(displayScanCode(code), code);
    queueScan(code);
  }

  async function handleScan(code: string, matches: ScanMatch[]) {
    const intent = resolveOrderScan(matches, "purchaseOrder", null);
    switch (intent.kind) {
      case "order": {
        const m = intent.match;
        if (!RECEIVABLE.includes(m.status as PurchaseOrderStatus)) {
          warn(`${m.orderNumber} kan inte tas emot — ${PURCHASE_ORDER_STATUS_PILL[m.status as PurchaseOrderStatus]?.label ?? m.status}`);
          return;
        }
        ok(`${m.orderNumber} — ${m.partyName}`);
        router.push(orderHref(m.id));
        return;
      }
      case "articleWithoutOrder": {
        const article = intent.match;
        let found: PurchaseOrder[];
        try {
          found = await receivableOrdersForArticle(article.id);
        } catch (err) {
          warn(apiErrorMessage(err, "Kunde inte hämta ordrarna"));
          return;
        }
        if (found.length === 0) {
          warn(`Ingen inköpsorder väntar på ${articleLabel(article)}`);
          return;
        }
        const raw = rawCodes.current.get(code) ?? code;
        if (found.length === 1) {
          router.push(orderHref(found[0]!.id, raw));
          return;
        }
        setArticleOrders({ article, orders: found, code: raw });
        ok(`${articleLabel(article)} väntas på ${found.length} ordrar — välj en`);
        return;
      }
      case "location":
        warn("Välj en inköpsorder först — lagerplatsen skannas på ordern");
        return;
      case "wrongKind":
        warn(
          `${code} är en ${intent.match.kind === "salesOrder" ? "kundorder" : "tillverkningsorder"} — skanna en inköpsorder eller en artikel`,
        );
        return;
      default:
        warn(`Ingen träff för ${code}`);
    }
  }

  const listed = articleOrders?.orders ?? orders ?? [];

  return (
    <MobileScreen title="Inleverans" subtitle="Väntas in" back="/mobil">
      <ScanInput onScan={onScan} placeholder="Skanna inköpsorder eller artikel…" />
      {feedback && <MobileNotice tone={feedback.tone}>{feedback.text}</MobileNotice>}

      {articleOrders ? (
        <div className={own.sectionHead}>
          <h2 className={styles.sectionTitle}>Ordrar som väntar på {articleLabel(articleOrders.article)}</h2>
          <button
            type="button"
            className={styles.textButton}
            onClick={() => {
              setArticleOrders(null);
              clear();
            }}
          >
            Visa alla
          </button>
        </div>
      ) : (
        <div className={styles.segments} role="group" aria-label="Visa">
          {MOBILE_DELIVERY_VIEWS.map((f) => (
            <button
              key={f.key}
              type="button"
              className={styles.segment}
              aria-pressed={f.key === filter}
              onClick={() => router.replace(f.key === "idag" ? ROOT : `${ROOT}?visa=${f.key}`)}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      {orders === null && !articleOrders && <MobileNotice tone="error">Kunde inte hämta ordrarna</MobileNotice>}
      {orders !== null && listed.length === 0 && <p className={styles.empty}>{EMPTY_TEXT[filter]}</p>}

      <div className={own.orders}>
        {listed.map((o) => {
          const pill = PURCHASE_ORDER_STATUS_PILL[o.status];
          const late = isLateDelivery(o.nextDeliveryDate, today);
          const kind = deliveryDateKind(o.supplierConfirmation);
          const left = rowsLeftLabel(o.openRowCount);
          return (
            <button
              key={o.id}
              type="button"
              className={`${styles.orderCard} ${own.orderLink}`}
              onClick={() => router.push(orderHref(o.id, articleOrders?.code))}
            >
              <span className={own.orderTop}>
                <span className={styles.orderNumber}>{o.orderNumber}</span>
                <StatusPill status={pill.status} label={pill.label} compact />
              </span>
              <span>{o.supplierName}</span>
              <span className={own.orderMeta}>
                {o.nextDeliveryDate ? (
                  <span className={late ? own.late : undefined}>
                    {late ? "Sen · " : ""}
                    {o.nextDeliveryDate}
                    {kind ? ` (${kind})` : ""}
                  </span>
                ) : (
                  <span>Inget leveransdatum</span>
                )}
                {left && <span>{left}</span>}
              </span>
            </button>
          );
        })}
      </div>

      {!articleOrders && orders !== null && total > orders.length && (
        <p className={styles.muted}>
          Visar {orders.length} av {total} ordrar — skanna ordern eller en artikel för att hitta resten.
        </p>
      )}
    </MobileScreen>
  );
}
