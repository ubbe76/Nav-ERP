"use client";

import { useEffect, useState } from "react";
import { StatusPill } from "../ui/StatusPill";
import { Table } from "../ui/Table";
import { FormError } from "../ui/Form";
import { apiFetch } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import { formatQuantity } from "../../lib/format";
import { hasRest, orderSupplierConfirmation, rowConfirmationCell, rowConfirmedDate, rowWantedDate } from "../../lib/purchaseRowConfirmation";
import { toUnitQuantity } from "../../lib/units";
import { PURCHASE_ORDER_STATUS_PILL, type PurchaseOrder, type PurchaseOrderRow } from "../../lib/types";
import { termsLabel } from "../documents/TermsFields";
import { OverviewLink, type OverviewContentProps } from "./OverviewLink";
import styles from "./OrderOverview.module.css";

// Same column family as the Artikelöversikt; the Table scrolls sideways when
// the panel is narrower than the sum (phone width).
const COLUMNS = [
  { key: "article", label: "Artikel", width: "110px" },
  { key: "name", label: "Benämning", width: "minmax(120px, 1fr)" },
  { key: "ordered", label: "Antal", width: "70px", align: "right" as const },
  { key: "received", label: "Mottaget", width: "76px", align: "right" as const },
  { key: "rest", label: "Kvar", width: "64px", align: "right" as const },
  { key: "unit", label: "Enhet", width: "52px" },
  { key: "date", label: "Leveransdatum", width: "112px" },
];

function Fact({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={wide ? styles.wide : undefined}>
      <div className={styles.label}>{label}</div>
      <div className={styles.value}>{children}</div>
    </div>
  );
}

// Bekräftad av leverantör as the IO list's column says it.
const SUPPLIER_CONFIRMATION_LABELS = { confirmed: "Ja", partial: "Delvis", none: "Nej" } as const;

function supplierConfirmationText(order: PurchaseOrder, rows: PurchaseOrderRow[]): string | null {
  const confirmation = orderSupplierConfirmation(order, rows);
  return confirmation ? SUPPLIER_CONFIRMATION_LABELS[confirmation] : null;
}

// Inköpsorderöversikten: the order header and the rows with their effective
// delivery date. Read-only, no prices.
export function PurchaseOrderOverviewContent({ id, onOpen, onLabel }: OverviewContentProps) {
  const [order, setOrder] = useState<PurchaseOrder | null>(null);
  const [rows, setRows] = useState<PurchaseOrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setOrder(null);
    setRows([]);
    Promise.all([
      apiFetch<PurchaseOrder>(`/api/v1/purchase-orders/${id}`),
      apiFetch<PurchaseOrderRow[]>(`/api/v1/purchase-orders/${id}/rows`),
    ])
      .then(([o, r]) => {
        if (cancelled) return;
        setOrder(o);
        setRows(r);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(apiErrorMessage(err, "Kunde inte hämta inköpsorderöversikten"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const orderNumber = order?.orderNumber;
  useEffect(() => {
    if (orderNumber) onLabel?.(orderNumber);
  }, [orderNumber, onLabel]);

  const confirmation = order ? supplierConfirmationText(order, rows) : null;
  const address = order?.deliveryAddress;
  const terms = order ? termsLabel(order.deliveryTermCode, order.deliveryTermName) : null;

  return (
    <div>
      <FormError margin="below">{error}</FormError>

      {order && (
        <>
          <div className={styles.head}>
            <span className={styles.title}>{order.orderNumber}</span>
            <StatusPill
              status={PURCHASE_ORDER_STATUS_PILL[order.status].status}
              label={PURCHASE_ORDER_STATUS_PILL[order.status].label}
              compact
            />
            {loading && <span className={styles.loading}>Hämtar…</span>}
          </div>

          <div className={styles.facts}>
            <Fact label="Leverantör">{order.supplierName}</Fact>
            {order.supplierOrderNumber && <Fact label="Leverantörens ordernummer">{order.supplierOrderNumber}</Fact>}
            <Fact label="Önskat leveransdatum">{order.expectedDeliveryDate ?? "—"}</Fact>
            <Fact label="Bekräftat leveransdatum">{order.confirmedDeliveryDate ?? "—"}</Fact>
            {confirmation && <Fact label="Bekräftad av leverantör">{confirmation}</Fact>}
            {order.yourReference && <Fact label="Er referens">{order.yourReference}</Fact>}
            {order.ourReference && <Fact label="Vår referens">{order.ourReference}</Fact>}
            {terms && <Fact label="Leveransvillkor">{terms}</Fact>}
            {address && (
              <Fact label="Leveransadress" wide>
                <span className={styles.lines}>
                  {[address.name, address.address, [address.postalCode, address.city].filter(Boolean).join(" "), address.country !== "SE" ? address.country : ""]
                    .filter(Boolean)
                    .join("\n")}
                </span>
              </Fact>
            )}
            {order.note && (
              <Fact label="Notering" wide>
                <span className={styles.lines}>{order.note}</span>
              </Fact>
            )}
          </div>

          <Table<PurchaseOrderRow>
            columns={COLUMNS}
            rows={rows}
            emptyText="Ordern har inga rader"
            renderCell={(row, key) => {
              const finished = !hasRest(row);
              switch (key) {
                case "article":
                  return (
                    <OverviewLink target={{ kind: "article", id: row.articleId }} onOpen={onOpen} className={styles.link}>
                      {row.articleNumber}
                    </OverviewLink>
                  );
                case "name":
                  return (
                    <>
                      <span className={styles.rowName}>{row.articleName}</span>
                      {row.moOrderNumber && (
                        // The row data carries the TO's number but not its id,
                        // so it cannot be an OverviewLink.
                        <span className={styles.sub}>Lego · {row.moOrderNumber}</span>
                      )}
                    </>
                  );
                case "ordered":
                  return formatQuantity(toUnitQuantity(Number(row.quantityOrdered), row.unitFactor));
                case "received":
                  return formatQuantity(toUnitQuantity(Number(row.quantityReceived), row.unitFactor));
                case "rest": {
                  const rest = Math.max(0, Number(row.quantityOrdered) - Number(row.quantityReceived));
                  return <span className={finished ? styles.muted : undefined}>{formatQuantity(toUnitQuantity(rest, row.unitFactor))}</span>;
                }
                case "unit":
                  return row.unitCode;
                case "date": {
                  // Bekräftat wins over Önskat, like purchaseRowArrivalDate.
                  const confirmed = rowConfirmedDate(row, order);
                  const wanted = rowWantedDate(row, order);
                  const cell = rowConfirmationCell(row, order);
                  if (confirmed) {
                    return (
                      <span className={finished ? styles.done : undefined}>
                        {confirmed}
                        <span className={styles.sub}> bekräftat</span>
                      </span>
                    );
                  }
                  return (
                    <>
                      {wanted ? (
                        <span className={finished ? styles.done : undefined}>
                          {wanted}
                          <span className={styles.sub}> önskat</span>
                        </span>
                      ) : (
                        <span className={styles.muted}>Saknar datum</span>
                      )}
                      {cell.kind === "missing" && <span className={`${styles.sub} ${styles.missing}`}> ej bekräftat</span>}
                    </>
                  );
                }
                default:
                  return null;
              }
            }}
          />
        </>
      )}

      {!order && !error && loading && <p className={styles.hint}>Hämtar…</p>}
    </div>
  );
}
