"use client";

import Link from "next/link";
import { ArrowLeftRight } from "lucide-react";
import { StatusPill } from "../../ui/StatusPill";
import { usePlaceLabels } from "../../stock/WarehouseMode";
import { useCanOpen } from "../../PermissionsProvider";
import { formatQuantity } from "../../../lib/format";
import type { StockBalance, StockLocation } from "../../../lib/types";
import { MobileFact, MobileList, MobileRow, MobileScreen } from "../MobileScreen";
import styles from "../Mobile.module.css";
import own from "../article/MobileArticle.module.css";

// A lagerplats in the mobile part (a scanned LP label opens it): the place
// — the warehouse with Flera lager, Spärrad/Inaktiv — and the articles on it
// with their balances, each opening Artikel och saldo; Flytta härifrån
// starts Flytta with the place as Från.
export function MobileLocationCard({ location, balances }: { location: StockLocation; balances: StockBalance[] | null }) {
  const canOpen = useCanOpen();
  const placeLabels = usePlaceLabels();
  const transferHref = `/mobil/flytta?fran=${location.id}`;
  const canTransfer = location.active && canOpen(transferHref) && (balances ?? []).some((b) => Number(b.quantityOnHand) > 0);
  const articleLinks = canOpen("/mobil/artikel");

  return (
    <MobileScreen
      title={location.name}
      subtitle={placeLabels.multipleWarehouses ? location.warehouseName : location.labelCode}
      back="/mobil"
      bottom={
        canTransfer ? (
          <Link href={transferHref} className={styles.primary}>
            <ArrowLeftRight size={18} strokeWidth={2} aria-hidden="true" />
            Flytta härifrån
          </Link>
        ) : undefined
      }
    >
      <section className={styles.card}>
        <div className={styles.cardTitleRow}>
          <h2 className={styles.cardTitle}>{placeLabels.place(location.warehouseName, location.name)}</h2>
          <span className={own.pills}>
            {location.blocked && <StatusPill status="delayed" label="Spärrad" compact />}
            {!location.active && <StatusPill status="stopped" label="Inaktiv" compact />}
          </span>
        </div>
        <div className={styles.facts}>
          <MobileFact label="Etikettkod">{location.labelCode}</MobileFact>
          <MobileFact label="Fast lagerplats">{location.fixed ? "Ja" : "Nej"}</MobileFact>
          {location.blocked && location.blockedNote && (
            <MobileFact label="Spärrad" wide>
              {location.blockedNote}
            </MobileFact>
          )}
        </div>
      </section>

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>Artiklar</h2>
        {balances === null ? (
          <p className={styles.muted}>Kunde inte läsa saldot just nu.</p>
        ) : balances.length === 0 ? (
          <p className={styles.muted}>Inget i lager på platsen.</p>
        ) : (
          <MobileList label="Artiklar">
            {balances.map((b) => (
              <MobileRow
                key={b.articleId}
                href={articleLinks ? `/mobil/artikel/${b.articleId}` : undefined}
                title={b.articleNumber}
                sub={b.articleName}
                end={
                  <span className={`${own.quantity} ${Number(b.quantityOnHand) < 0 ? styles.negative : ""}`}>
                    {formatQuantity(b.quantityOnHand)} {b.unitCode}
                  </span>
                }
              />
            ))}
          </MobileList>
        )}
      </section>
    </MobileScreen>
  );
}
