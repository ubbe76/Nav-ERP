"use client";

import { useEffect, useState } from "react";
import { StatusPill } from "../ui/StatusPill";
import { Table } from "../ui/Table";
import { FormError } from "../ui/Form";
import { apiFetch } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import { formatQuantity } from "../../lib/format";
import { toUnitQuantity } from "../../lib/units";
import {
  MANUFACTURING_ORDER_STATUS_PILL,
  SALES_ORDER_STATUS_PILL,
  type ManufacturingOrderStatus,
  type SalesOrder,
  type SalesOrderRow,
} from "../../lib/types";
import { termsLabel } from "../documents/TermsFields";
import { OverviewLink, type OverviewContentProps } from "./OverviewLink";
import styles from "./OrderOverview.module.css";

const COLUMNS = [
  { key: "article", label: "Artikel", width: "110px" },
  { key: "name", label: "Benämning", width: "minmax(120px, 1fr)" },
  { key: "ordered", label: "Antal", width: "70px", align: "right" as const },
  { key: "delivered", label: "Levererat", width: "76px", align: "right" as const },
  { key: "rest", label: "Kvar", width: "64px", align: "right" as const },
  { key: "unit", label: "Enhet", width: "52px" },
  { key: "date", label: "Leveransdatum", width: "112px" },
  { key: "mos", label: "Tillverkningsorder", width: "minmax(130px, 1fr)" },
];

function Fact({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={wide ? styles.wide : undefined}>
      <div className={styles.label}>{label}</div>
      <div className={styles.value}>{children}</div>
    </div>
  );
}

// Kundorderöversikten: the order header with its delivery address and the
// rows with their effective delivery date and linked TOs. Read-only, no prices.
export function SalesOrderOverviewContent({ id, onOpen, onLabel }: OverviewContentProps) {
  const [order, setOrder] = useState<SalesOrder | null>(null);
  const [rows, setRows] = useState<SalesOrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setOrder(null);
    setRows([]);
    Promise.all([
      apiFetch<SalesOrder>(`/api/v1/sales-orders/${id}`),
      apiFetch<SalesOrderRow[]>(`/api/v1/sales-orders/${id}/rows`),
    ])
      .then(([o, r]) => {
        if (cancelled) return;
        setOrder(o);
        setRows(r);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(apiErrorMessage(err, "Kunde inte hämta kundorderöversikten"));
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

  const addressText = order?.deliveryAddress
    ? [
        order.deliveryAddressLabel,
        order.deliveryAddress,
        [order.deliveryPostalCode, order.deliveryCity].filter(Boolean).join(" "),
      ]
        .filter(Boolean)
        .join("\n")
    : null;
  const deliveryTerms = order ? termsLabel(order.deliveryTermCode, order.deliveryTermName) : null;
  const carrier = order ? termsLabel(order.carrierCode, order.carrierName) : null;

  return (
    <div>
      <FormError margin="below">{error}</FormError>

      {order && (
        <>
          <div className={styles.head}>
            <span className={styles.title}>{order.orderNumber}</span>
            <StatusPill
              status={SALES_ORDER_STATUS_PILL[order.status].status}
              label={SALES_ORDER_STATUS_PILL[order.status].label}
              compact
            />
            {loading && <span className={styles.loading}>Hämtar…</span>}
          </div>

          <div className={styles.facts}>
            <Fact label="Kund">{order.customerName}</Fact>
            {order.invoiceCustomer && (
              <Fact label="Fakturakund">
                {order.invoiceCustomer.customerNumber} {order.invoiceCustomer.name}
              </Fact>
            )}
            {order.customerOrderNumber && <Fact label="Kundens ordernummer">{order.customerOrderNumber}</Fact>}
            {order.customerInquiryNumber && <Fact label="Kundens förfrågan">{order.customerInquiryNumber}</Fact>}
            {order.customerReference && <Fact label="Referens">{order.customerReference}</Fact>}
            {order.requestedDeliveryDate && order.requestedDeliveryDate !== order.expectedDeliveryDate && (
              <Fact label="Önskat leveransdatum">{order.requestedDeliveryDate}</Fact>
            )}
            <Fact label="Leveransdatum">{order.expectedDeliveryDate ?? "—"}</Fact>
            {deliveryTerms && <Fact label="Leveransvillkor">{deliveryTerms}</Fact>}
            {carrier && <Fact label="Speditör">{carrier}</Fact>}
            <Fact label="Leveransadress" wide>
              {addressText ? <span className={styles.lines}>{addressText}</span> : <span className={styles.muted}>—</span>}
            </Fact>
            {order.note && (
              <Fact label="Notering" wide>
                <span className={styles.lines}>{order.note}</span>
              </Fact>
            )}
          </div>

          <Table<SalesOrderRow>
            columns={COLUMNS}
            rows={rows}
            emptyText="Ordern har inga rader"
            renderCell={(row, key) => {
              const rest = Math.max(0, Number(row.quantityOrdered) - Number(row.quantityDelivered));
              const finished = rest === 0;
              switch (key) {
                case "article":
                  return (
                    <OverviewLink target={{ kind: "article", id: row.articleId }} onOpen={onOpen} className={styles.link}>
                      {row.articleNumber}
                    </OverviewLink>
                  );
                case "name":
                  return row.articleName;
                case "ordered":
                  return formatQuantity(toUnitQuantity(Number(row.quantityOrdered), row.unitFactor));
                case "delivered":
                  return formatQuantity(toUnitQuantity(Number(row.quantityDelivered), row.unitFactor));
                case "rest":
                  return <span className={finished ? styles.muted : undefined}>{formatQuantity(toUnitQuantity(rest, row.unitFactor))}</span>;
                case "unit":
                  return row.unitCode;
                case "date": {
                  // The row's own date, else the order's (salesRowDeliveryDate).
                  const date = row.expectedDeliveryDate ?? order.expectedDeliveryDate;
                  if (!date) return <span className={styles.muted}>Saknar datum</span>;
                  return (
                    <span className={finished ? styles.done : undefined}>
                      {date}
                      {row.expectedDeliveryDate && row.expectedDeliveryDate !== order.expectedDeliveryDate && (
                        <span className={styles.sub}> eget</span>
                      )}
                    </span>
                  );
                }
                case "mos":
                  if (row.manufacturingOrders.length === 0) return null;
                  return (
                    <span className={styles.moList}>
                      {row.manufacturingOrders.map((mo) => {
                        const pill = MANUFACTURING_ORDER_STATUS_PILL[mo.status as ManufacturingOrderStatus];
                        return (
                          <span key={mo.id} className={styles.moItem}>
                            <OverviewLink target={{ kind: "manufacturing_order", id: mo.id }} onOpen={onOpen} className={styles.link}>
                              {mo.orderNumber}
                            </OverviewLink>
                            {pill && <StatusPill status={pill.status} label={pill.label} compact />}
                          </span>
                        );
                      })}
                    </span>
                  );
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
