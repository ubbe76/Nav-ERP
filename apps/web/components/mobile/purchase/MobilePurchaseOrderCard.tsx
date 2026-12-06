"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Mail, Phone } from "lucide-react";
import { apiFetch } from "../../../lib/api";
import { confirmDelete, confirmDialog } from "../../../lib/confirm";
import { documentLanguageOf } from "../../../lib/documentLanguage";
import { apiErrorMessage } from "../../../lib/errorMessages";
import { formatMoney, formatQuantity, formatUnitPrice } from "../../../lib/format";
import { notify } from "../../../lib/notice";
import { COVERAGE_STATUSES } from "../../../lib/purchaseCoverage";
import { hasRest, orderSupplierConfirmation, rowConfirmedDate, rowWantedDate } from "../../../lib/purchaseRowConfirmation";
import { purchaseRowAmount, purchaseRowRemovable } from "../../../lib/purchaseRowEdit";
import { askBumpRevision } from "../../../lib/revision";
import { toUnitPrice, toUnitQuantity } from "../../../lib/units";
import { PURCHASE_ORDER_STATUS_PILL, type PurchaseOrder, type PurchaseOrderRow } from "../../../lib/types";
import { SendEmailModal } from "../../mail/MailSection";
import { useCan, useCanOpen } from "../../PermissionsProvider";
import { formatDeliveryAddress } from "../../purchase/DeliveryAddressForm";
import { fetchNeedWarnings } from "../../purchase/PurchaseCoverage";
import { StatusPill } from "../../ui/StatusPill";
import { MobileFact, MobileNotice, MobileScreen } from "../MobileScreen";
import frame from "../Mobile.module.css";
import { MOBILE_PURCHASE_ORDERS, mobilePurchaseOrderHref, SUPPLIER_CONFIRMATION_LABEL } from "./labels";
import styles from "./MobilePurchase.module.css";

// Who to call or write to about the order: the supplier's huvudkontakt, else
// the supplier's own number; the address is the one a sent order goes to
// (the API's defaultRecipient). Read by the page.
export interface MobileSupplierContact {
  name: string | null;
  phone: string | null;
  email: string | null;
}

// Goods can be received on these (shared PURCHASE_ORDER_RECEIVABLE_STATUSES;
// the API tries the status again under its lock).
const RECEIVABLE: ReadonlySet<string> = new Set(["sent", "confirmed", "partially_received"]);

type Action = "confirm" | "cancel" | "close";

// The inköpsorder card of the mobile part: the header's facts, the rows and
// what the desktop card's action bar offers that makes sense on a phone —
// Skicka via e-post (the desktop dialog, which sets Skickad), Bekräfta, Ta
// emot (the mobile Inleverans), Stäng order and Avbryt order. Ändra, + Ny rad
// and a row's Ändra are screens of their own. Every status rule is the
// API's; the buttons only mirror the desktop card's.
export function MobilePurchaseOrderCard({
  order,
  rows,
  contact,
  drawingCount,
  today,
}: {
  order: PurchaseOrder;
  rows: PurchaseOrderRow[];
  contact: MobileSupplierContact;
  drawingCount: number;
  today: string;
}) {
  const router = useRouter();
  const canWrite = useCan()(["inkop"]);
  const canReceive = useCanOpen()("/mobil/inleverans");
  const pill = PURCHASE_ORDER_STATUS_PILL[order.status];
  const href = mobilePurchaseOrderHref(order.id);
  // Header and rows stay editable until the order is fully received, closed
  // or cancelled (the open statuses).
  const editable = COVERAGE_STATUSES.has(order.status) && canWrite;
  const receivable = rows.filter(hasRest);
  const confirmation = orderSupplierConfirmation(order, rows);
  const total = rows.reduce((sum, r) => sum + purchaseRowAmount(r), 0);

  const [pending, setPending] = useState<Action | "row" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needWarnings, setNeedWarnings] = useState<string[]>([]);
  const [mailOpen, setMailOpen] = useState(false);

  async function runAction(action: Action) {
    if (
      action === "cancel" &&
      !(await confirmDialog(`Avbryta ${order.orderNumber}? En avbruten inköpsorder tas inte emot och skickas inte.`, {
        confirmLabel: "Avbryt order",
        danger: true,
      }))
    ) {
      return;
    }
    setError(null);
    setPending(action);
    try {
      await apiFetch(`/api/v1/purchase-orders/${order.id}/${action}`, { method: "POST" });
      // Bekräfta fills the confirmed dates: the rows that now come after
      // their need are listed, as on the desktop card (never blocks).
      if (action === "confirm") setNeedWarnings(await fetchNeedWarnings(order.id, rows));
      router.refresh();
    } catch (err) {
      setError(apiErrorMessage(err, "Åtgärden misslyckades"));
    } finally {
      setPending(null);
    }
  }

  async function removeRow(row: PurchaseOrderRow) {
    if (!(await confirmDelete(`Ta bort ${row.articleNumber} ur ordern?`))) return;
    const bumpRevision = await askBumpRevision(order.revision);
    setError(null);
    setPending("row");
    try {
      await apiFetch(`/api/v1/purchase-orders/${order.id}/rows/${row.id}?bumpRevision=${bumpRevision}`, { method: "DELETE" });
      router.refresh();
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte ta bort raden"));
    } finally {
      setPending(null);
    }
  }

  const busy = pending !== null;
  const canConfirm = canWrite && (order.status === "draft" || order.status === "sent");
  const canTakeIn = canReceive && RECEIVABLE.has(order.status) && receivable.length > 0;
  // A closed order can still be sent (the last receipt closes it); only an
  // Avbruten one is refused — the desktop card's rule.
  const mailable = canWrite && order.status !== "cancelled";
  const canCancel = canWrite && (order.status === "draft" || order.status === "sent" || order.status === "confirmed");
  const canClose = canWrite && order.status === "received";

  // The bottom bar: what comes next for the order. An Utkast is sent, a
  // Skickad order is confirmed or received, a Bekräftad one received.
  const bottomButtons = [
    order.status === "draft" && mailable && (
      <button key="send" type="button" className={frame.primary} disabled={busy} onClick={() => setMailOpen(true)}>
        Skicka via e-post
      </button>
    ),
    canTakeIn && (
      <Link key="receive" href={`/mobil/inleverans/${order.id}`} className={frame.primary}>
        Ta emot
      </Link>
    ),
    canConfirm && (
      <button
        key="confirm"
        type="button"
        className={order.status === "draft" || canTakeIn ? frame.secondary : frame.primary}
        disabled={busy}
        onClick={() => void runAction("confirm")}
      >
        {pending === "confirm" ? "Arbetar…" : "Bekräfta"}
      </button>
    ),
    canClose && (
      <button key="close" type="button" className={frame.primary} disabled={busy} onClick={() => void runAction("close")}>
        {pending === "close" ? "Arbetar…" : "Stäng order"}
      </button>
    ),
  ].filter(Boolean);

  return (
    <MobileScreen
      title={order.orderNumber}
      subtitle={order.supplierName}
      back={MOBILE_PURCHASE_ORDERS}
      action={
        editable ? (
          <Link href={`${href}/andra`} className={frame.textButton}>
            Ändra
          </Link>
        ) : undefined
      }
      bottom={bottomButtons.length > 0 ? <div className={frame.bottomRow}>{bottomButtons}</div> : undefined}
    >
      {error && <MobileNotice tone="error">{error}</MobileNotice>}
      {needWarnings.length > 0 && (
        <MobileNotice tone="warn">
          <div>
            Kommer för sent för behovet
            <ul className={styles.warningList}>
              {needWarnings.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        </MobileNotice>
      )}

      <div className={frame.card}>
        <div className={frame.cardTitleRow}>
          <h2 className={frame.cardTitle}>{order.supplierName}</h2>
          <StatusPill status={pill.status} label={pill.label} />
        </div>
        <div className={frame.facts}>
          <MobileFact label="Önskat leveransdatum">{order.expectedDeliveryDate ?? "–"}</MobileFact>
          <MobileFact label="Bekräftat leveransdatum">{order.confirmedDeliveryDate ?? "–"}</MobileFact>
          <MobileFact label="Bekräftad av leverantör">
            {confirmation ? (
              <span className={confirmation === "confirmed" ? undefined : styles.unconfirmed}>{SUPPLIER_CONFIRMATION_LABEL[confirmation]}</span>
            ) : (
              "–"
            )}
          </MobileFact>
          <MobileFact label="Leverantörens ordernummer">{order.supplierOrderNumber ?? "–"}</MobileFact>
          <MobileFact label="Er referens">{order.yourReference ?? "–"}</MobileFact>
          <MobileFact label="Vår referens">{order.ourReference ?? "–"}</MobileFact>
          <MobileFact label="Revision och valuta">
            Rev {order.revision} · {order.currency}
          </MobileFact>
          <MobileFact label="Frakt på vårt konto">{order.freightPaidByUs ? "Ja" : "Nej"}</MobileFact>
          {order.deliveryAddress && (
            <MobileFact label="Leveransadress" wide>
              {formatDeliveryAddress(order.deliveryAddress)}
            </MobileFact>
          )}
          {order.note && (
            <MobileFact label="Anteckning" wide>
              {order.note}
            </MobileFact>
          )}
        </div>
        {(contact.phone || contact.email) && (
          <div className={styles.linkRow}>
            {contact.phone && (
              <a href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`} className={`${frame.secondary} ${frame.small}`}>
                <Phone size={18} strokeWidth={2} aria-hidden="true" />
                Ring
              </a>
            )}
            {contact.email && (
              <a href={`mailto:${contact.email}`} className={`${frame.secondary} ${frame.small}`}>
                <Mail size={18} strokeWidth={2} aria-hidden="true" />
                E-post
              </a>
            )}
          </div>
        )}
        {(contact.phone || contact.email) && contact.name && <p className={frame.muted}>Kontakt: {contact.name}</p>}
      </div>

      <section className={frame.section}>
        <h2 className={frame.sectionTitle}>Rader</h2>
        {rows.length === 0 && <p className={frame.muted}>Inga rader tillagda än.</p>}
        {rows.map((row) => {
          const ordered = toUnitQuantity(Number(row.quantityOrdered), row.unitFactor);
          const received = toUnitQuantity(Number(row.quantityReceived), row.unitFactor);
          const rest = toUnitQuantity(Math.max(0, Number(row.quantityOrdered) - Number(row.quantityReceived)), row.unitFactor);
          const confirmed = rowConfirmedDate(row, order);
          const wanted = rowWantedDate(row, order);
          const open = hasRest(row);
          const late = open && COVERAGE_STATUSES.has(order.status) && (confirmed ?? wanted) != null && (confirmed ?? wanted)! < today;
          return (
            <div key={row.id} className={styles.orderRow}>
              <div>
                <div className={styles.rowNumber}>{row.articleNumber}</div>
                <div className={styles.rowName}>{row.articleName}</div>
                {row.moOperationId !== null && row.moOrderNumber !== null && (
                  <div className={styles.rowNote}>
                    Lego för {row.moOrderNumber} · Op {row.moOperationSequenceNo}
                    {row.moOperationDescription ? ` · ${row.moOperationDescription}` : ""}
                    {row.setupPrice != null ? ` — Ställpris ${formatMoney(Number(row.setupPrice))} ${order.currency}` : ""}
                  </div>
                )}
              </div>
              <div className={styles.quantities}>
                <MobileFact label="Beställt">
                  {formatQuantity(ordered)} {row.unitCode}
                </MobileFact>
                <MobileFact label="Mottaget">
                  {formatQuantity(received)} {row.unitCode}
                </MobileFact>
                <MobileFact label="Kvar">
                  {formatQuantity(rest)} {row.unitCode}
                </MobileFact>
              </div>
              <div className={`${styles.rowNote} ${late ? styles.late : ""}`}>
                {confirmed
                  ? `Bekräftat leveransdatum ${confirmed}`
                  : wanted
                    ? `Önskat leveransdatum ${wanted} · inte bekräftat`
                    : "Inget leveransdatum"}
                {late ? " · Sen" : ""}
              </div>
              <div className={styles.rowMoney}>
                <span>
                  Á-pris {formatUnitPrice(toUnitPrice(Number(row.unitPrice), row.unitFactor))} {order.currency}/{row.unitCode}
                </span>
                <strong>
                  {formatMoney(purchaseRowAmount(row))} {order.currency}
                </strong>
              </div>
              {editable && (
                <div className={styles.rowActions}>
                  {purchaseRowRemovable(row) && (
                    <button type="button" className={`${frame.textButton} ${styles.dangerText}`} disabled={busy} onClick={() => void removeRow(row)}>
                      Ta bort
                    </button>
                  )}
                  <Link href={`${href}/rad/${row.id}`} className={frame.textButton}>
                    Ändra
                  </Link>
                </div>
              )}
            </div>
          );
        })}
        {rows.length > 0 && (
          <div className={styles.total}>
            <span>Summa</span>
            <span className={styles.totalValue}>
              {formatMoney(total)} {order.currency}
            </span>
          </div>
        )}
        {editable && (
          <Link href={`${href}/rad/ny`} className={`${frame.secondary} ${frame.small}`}>
            + Ny rad
          </Link>
        )}
      </section>

      <section className={frame.section}>
        <h2 className={frame.sectionTitle}>Dokument</h2>
        <div className={styles.linkRow}>
          {mailable && order.status !== "draft" && (
            <button type="button" className={`${frame.secondary} ${frame.small}`} disabled={busy} onClick={() => setMailOpen(true)}>
              Skicka via e-post
            </button>
          )}
          <a href={`/api/v1/purchase-orders/${order.id}/pdf`} className={`${frame.secondary} ${frame.small}`} target="_blank" rel="noreferrer">
            Visa PDF
          </a>
        </div>
      </section>

      {canCancel && (
        <button type="button" className={`${frame.danger} ${frame.small}`} disabled={busy} onClick={() => void runAction("cancel")}>
          {pending === "cancel" ? "Arbetar…" : "Avbryt order"}
        </button>
      )}

      {mailOpen && (
        // The desktop card's dialog and endpoint: a sent mail makes an Utkast
        // Skickad (purchase.md) — the same rule, the same call.
        <div className={styles.touch}>
          <SendEmailModal
            open
            onClose={() => setMailOpen(false)}
            config={{
              label: "Skicka via e-post",
              modalTitle: `Skicka ${order.orderNumber} via e-post`,
              endpoint: `/api/v1/purchase-orders/${order.id}/send-email`,
              ccSupplierId: order.supplierId,
              mail: {
                kind: "purchaseOrder",
                language: documentLanguageOf(order.supplierLanguage),
                values: {
                  number: order.orderNumber,
                  supplier: order.supplierName,
                  contact: order.yourReference,
                  deliveryDate: order.expectedDeliveryDate,
                },
              },
            }}
            defaultTo={order.defaultRecipient ?? ""}
            drawingCount={drawingCount}
            onSuccess={() => {
              setMailOpen(false);
              notify(`${order.orderNumber} är skickad`);
              router.refresh();
            }}
          />
        </div>
      )}
    </MobileScreen>
  );
}
