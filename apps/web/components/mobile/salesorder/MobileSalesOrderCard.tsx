"use client";

import Link from "next/link";
import { Mail, MapPin, Phone } from "lucide-react";
import { StatusPill } from "../../ui/StatusPill";
import { useCanOpen } from "../../PermissionsProvider";
import { deliveryBlockedText } from "../../../lib/deliveryBlocked";
import { formatQuantity } from "../../../lib/format";
import { toUnitQuantity } from "../../../lib/units";
import {
  MANUFACTURING_ORDER_STATUS_PILL,
  SALES_ORDER_STATUS_PILL,
  type Customer,
  type ManufacturingOrderStatus,
  type PartnerContact,
  type SalesOrder,
  type SalesOrderRow,
} from "../../../lib/types";
import { MobileFact, MobileList, MobileRow, MobileScreen } from "../MobileScreen";
import { mapsHref, orderContact, telHref } from "./orderContact";
import styles from "../Mobile.module.css";
import own from "./MobileSalesOrder.module.css";

// One kundorder in the mobile part, read only and without prices: the
// customer, status, dates and references, the delivery address with Kartor,
// Ring and E-post, and the rows — ordered, delivered and what is left in the
// row's own unit, the row's TO with its status, services marked Tjänst.
// Leverera opens the mobile Utleverans when the order can be delivered: the
// desktop card's rule — Bekräftad or Under tillverkning (deliveryBlockedText)
// with a row still short of its ordered quantity.
export function MobileSalesOrderCard({
  order,
  rows,
  customer,
  contacts,
}: {
  order: SalesOrder;
  rows: SalesOrderRow[];
  customer: Customer | null;
  contacts: PartnerContact[];
}) {
  const canOpen = useCanOpen();
  const pill = SALES_ORDER_STATUS_PILL[order.status];
  const open = rows.filter((r) => Number(r.quantityDelivered) < Number(r.quantityOrdered));
  const deliverHref = `/mobil/utleverans/${order.id}`;
  const canDeliver = deliveryBlockedText(order) === null && open.length > 0 && canOpen(deliverHref);
  const contact = orderContact(order.customerReference, contacts, customer);
  const tel = contact.phone ? telHref(contact.phone) : null;

  // The order's delivery address; without one the customer's own address.
  const ownAddress = order.deliveryAddress
    ? {
        title: "Leveransadress",
        lines: [
          order.deliveryAddressLabel,
          order.deliveryAddress,
          [order.deliveryPostalCode, order.deliveryCity].filter(Boolean).join(" "),
        ],
        mapLines: [order.deliveryAddress, order.deliveryPostalCode, order.deliveryCity],
      }
    : customer?.address
      ? {
          title: "Kundens adress",
          lines: [customer.address, [customer.postalCode, customer.city].filter(Boolean).join(" ")],
          mapLines: [customer.address, customer.postalCode, customer.city],
        }
      : null;
  const addressText = ownAddress ? ownAddress.lines.filter(Boolean).join("\n") : "";
  const maps = ownAddress ? mapsHref(ownAddress.mapLines) : null;
  const articleLinks = canOpen("/mobil/artikel");
  // The rows' TOs, each opening its card (a row is a link to its article,
  // so they get a list of their own).
  const manufacturingOrders = canOpen("/mobil/tillverkningsorder")
    ? rows.flatMap((row) => row.manufacturingOrders.map((mo) => ({ mo, row })))
    : [];

  return (
    <MobileScreen
      title={order.orderNumber}
      subtitle={order.customerName}
      back="/mobil/kundorder"
      bottom={
        canDeliver ? (
          <Link href={deliverHref} className={styles.primary}>
            Leverera
          </Link>
        ) : undefined
      }
    >
      <section className={styles.card}>
        <div className={styles.cardTitleRow}>
          <h2 className={styles.cardTitle}>{order.customerName}</h2>
          {pill && <StatusPill status={pill.status} label={pill.label} compact />}
        </div>
        <div className={styles.facts}>
          <MobileFact label="Leveransdatum">{order.expectedDeliveryDate ?? "–"}</MobileFact>
          <MobileFact label="Er referens">{order.customerReference || "–"}</MobileFact>
          {order.customerOrderNumber && <MobileFact label="Ert ordernr">{order.customerOrderNumber}</MobileFact>}
          {order.sourceQuote && <MobileFact label="Offertnummer">{order.sourceQuote.quoteNumber}</MobileFact>}
          {order.note && (
            <MobileFact label="Anteckning" wide>
              {order.note}
            </MobileFact>
          )}
        </div>
        {(tel || contact.email) && (
          <div className={own.actions}>
            {tel && (
              <a href={tel} className={`${styles.secondary} ${styles.small}`}>
                <Phone size={18} strokeWidth={2} aria-hidden="true" />
                Ring
              </a>
            )}
            {contact.email && (
              <a href={`mailto:${contact.email}`} className={`${styles.secondary} ${styles.small}`}>
                <Mail size={18} strokeWidth={2} aria-hidden="true" />
                E-post
              </a>
            )}
          </div>
        )}
      </section>

      {ownAddress && (
        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>{ownAddress.title}</h2>
          <p className={own.address}>{addressText}</p>
          {maps && (
            <a href={maps} target="_blank" rel="noopener noreferrer" className={`${styles.secondary} ${styles.small}`}>
              <MapPin size={18} strokeWidth={2} aria-hidden="true" />
              Kartor
            </a>
          )}
        </section>
      )}

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>Rader</h2>
        {rows.length === 0 ? (
          <p className={styles.muted}>Ordern har inga rader.</p>
        ) : (
          <MobileList label="Rader">
            {rows.map((row) => (
              <OrderRow
                key={row.id}
                row={row}
                orderDate={order.expectedDeliveryDate}
                href={articleLinks ? `/mobil/artikel/${row.articleId}` : undefined}
              />
            ))}
          </MobileList>
        )}
      </section>

      {manufacturingOrders.length > 0 && (
        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>Tillverkningsordrar</h2>
          <MobileList label="Tillverkningsordrar">
            {manufacturingOrders.map(({ mo, row }) => {
              const moPill = MANUFACTURING_ORDER_STATUS_PILL[mo.status as ManufacturingOrderStatus];
              return (
                <MobileRow
                  key={mo.id}
                  href={`/mobil/tillverkningsorder/${mo.id}`}
                  title={mo.orderNumber}
                  sub={`${row.articleNumber} ${row.articleName}`}
                  end={moPill && <StatusPill status={moPill.status} label={moPill.label} compact />}
                />
              );
            })}
          </MobileList>
        </section>
      )}
    </MobileScreen>
  );
}

function OrderRow({ row, orderDate, href }: { row: SalesOrderRow; orderDate: string | null; href?: string }) {
  const ordered = Number(row.quantityOrdered);
  const delivered = Number(row.quantityDelivered);
  // In the unit the row was entered in, as the desktop card shows it.
  const inUnit = (base: number) => formatQuantity(toUnitQuantity(base, row.unitFactor));
  const rest = Math.max(ordered - delivered, 0);
  const service = row.articleType === "service";
  const ownDate = row.expectedDeliveryDate && row.expectedDeliveryDate !== orderDate ? row.expectedDeliveryDate : null;
  const tos = row.manufacturingOrders;
  return (
    <MobileRow
      href={href}
      title={`${row.articleNumber} ${row.articleName}`}
      sub={`Antal ${inUnit(ordered)} ${row.unitCode} · Levererat ${inUnit(delivered)}`}
      note={
        service || ownDate || tos.length > 0 ? (
          <span className={own.rowLine}>
            {service && <StatusPill status="draft" label="Tjänst" compact />}
            {ownDate && <span>Leverans {ownDate}</span>}
            {tos.map((mo) => {
              const moPill = MANUFACTURING_ORDER_STATUS_PILL[mo.status as ManufacturingOrderStatus];
              return (
                <span key={mo.id} className={own.rowLine}>
                  {mo.orderNumber}
                  {moPill && <StatusPill status={moPill.status} label={moPill.label} compact />}
                </span>
              );
            })}
          </span>
        ) : undefined
      }
      end={
        rest > 0 ? (
          <span className={own.rest}>
            Kvar {inUnit(rest)} {row.unitCode}
          </span>
        ) : (
          <StatusPill status="done" label="Levererad" compact />
        )
      }
    />
  );
}
