import Link from "next/link";
import { StatusPill } from "../ui/StatusPill";
import { SectionHeading } from "../ui/SectionHeading";
import { API_URL } from "../../lib/api";
import { formatStockholmDate } from "../../lib/date";
import { ORDER_CONFIRMATION_STATUS, type PurchaseOrderConfirmationRef } from "../../lib/orderConfirmation";
import styles from "./OrderConfirmationsSection.module.css";

// The Dokument tab's list of the supplier's order confirmations read for
// this order (newest first); the file opens in a new tab.
export function OrderConfirmationsSection({ confirmations }: { confirmations: PurchaseOrderConfirmationRef[] }) {
  return (
    <section className={styles.section} aria-label="Ordererkännanden">
      <SectionHeading>Ordererkännanden</SectionHeading>
      {confirmations.length === 0 ? (
        <p className={styles.empty}>Inga ordererkännanden inlästa. Använd Läs in ordererkännande… på orderkortet.</p>
      ) : (
        <ul className={styles.list}>
          {confirmations.map((c) => {
            const pill = ORDER_CONFIRMATION_STATUS[c.status];
            return (
              <li key={c.id} className={styles.item}>
                <Link href={`/inkop/ordererkannanden/${c.id}`}>{c.confirmationNumber}</Link>
                <a href={`${API_URL}/api/v1/order-confirmations/${c.id}/file`} target="_blank" rel="noreferrer" className={styles.file}>
                  {c.filename}
                </a>
                <span className={styles.date}>{formatStockholmDate(c.appliedAt ?? c.createdAt)}</span>
                <StatusPill status={pill.status} label={pill.label} compact />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
