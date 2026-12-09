"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeftRight, FileText, Tag } from "lucide-react";
import { StatusPill } from "../../ui/StatusPill";
import { ArticleFileLink } from "../../articles/ArticleFileLink";
import { LabelPrintDialog } from "../../stock/LabelPrintDialog";
import { usePlaceLabels } from "../../stock/WarehouseMode";
import { useCanOpen } from "../../PermissionsProvider";
import { articleStockFigures } from "../../../lib/articleStockFigures";
import { formatQuantity } from "../../../lib/format";
import {
  ARTICLE_TYPE_LABELS,
  OVERVIEW_KIND_LABELS,
  type Article,
  type ArticleFile,
  type ArticleOverview,
  type ArticleOverviewRow,
  type StockBalance,
} from "../../../lib/types";
import { MobileFact, MobileList, MobileRow, MobileScreen } from "../MobileScreen";
import styles from "../Mobile.module.css";
import own from "./MobileArticle.module.css";

// How many demand/supply rows the screen lists; the rest are in
// Artikelöversikten in the whole of Nav.
const OVERVIEW_ROWS = 20;

// Where a demand/supply row's document opens in the mobile part (a TO has no
// screen of its own here).
function documentHref(row: ArticleOverviewRow): string | null {
  if (!row.documentId) return null;
  if (row.documentType === "sales_order") return `/mobil/kundorder/${row.documentId}`;
  if (row.documentType === "purchase_order") return `/mobil/inkopsorder/${row.documentId}`;
  if (row.documentType === "manufacturing_order") return `/mobil/tillverkningsorder/${row.documentId}`;
  return null;
}

// Artikel och saldo: the article at a glance, without prices — I lager,
// Disponibelt and Inkommande as the article register's summary counts them
// (lib/articleStockFigures.ts), the balance per lagerplats (spärrade marked),
// what is on its way in and out (Artikelöversikten's rows), and Flytta,
// Ritning and Etikett.
export function MobileArticleCard({
  article,
  balances,
  overview,
  files,
}: {
  article: Article;
  balances: StockBalance[] | null;
  overview: ArticleOverview | null;
  // The article's current files (loose ones and the active revisions'),
  // drawing revisions first.
  files: ArticleFile[];
}) {
  const canOpen = useCanOpen();
  const placeLabels = usePlaceLabels();
  const [labelOpen, setLabelOpen] = useState(false);
  const unit = article.unit;
  const service = article.type === "service";
  const figures = articleStockFigures(overview, balances);
  const held = (balances ?? []).filter((b) => Number(b.quantityOnHand) !== 0);
  const transferHref = `/mobil/flytta?artikel=${article.id}`;
  const canTransfer = !service && canOpen(transferHref) && held.some((b) => b.locationId && Number(b.quantityOnHand) > 0);
  const placeLinks = canOpen("/mobil/lagerplats");
  const overviewRows = overview?.rows ?? [];

  const drawingButton =
    files.length === 1 ? (
      <ArticleFileLink articleId={article.id} file={files[0]!} className={styles.secondary}>
        <FileText size={18} strokeWidth={2} aria-hidden="true" />
        Ritning
      </ArticleFileLink>
    ) : files.length > 1 ? (
      <a href="#ritningar" className={styles.secondary}>
        <FileText size={18} strokeWidth={2} aria-hidden="true" />
        Ritning
      </a>
    ) : null;

  return (
    <MobileScreen
      title={article.articleNumber}
      subtitle={article.name}
      back="/mobil/artikel"
      bottom={
        <div className={styles.bottomRow}>
          {canTransfer && (
            <Link href={transferHref} className={styles.primary}>
              <ArrowLeftRight size={18} strokeWidth={2} aria-hidden="true" />
              Flytta
            </Link>
          )}
          {drawingButton}
          <button type="button" className={styles.secondary} onClick={() => setLabelOpen(true)}>
            <Tag size={18} strokeWidth={2} aria-hidden="true" />
            Etikett
          </button>
        </div>
      }
    >
      <section className={styles.card}>
        <div className={styles.cardTitleRow}>
          <h2 className={styles.cardTitle}>{article.name}</h2>
          <span className={own.pills}>
            {article.isPhantom && <StatusPill status="draft" label="Fantom" compact />}
            {!article.active && <StatusPill status="stopped" label="Inaktiv" compact />}
          </span>
        </div>
        <div className={styles.facts}>
          <MobileFact label="Artikelnummer">{article.articleNumber}</MobileFact>
          <MobileFact label="Typ">{ARTICLE_TYPE_LABELS[article.type]}</MobileFact>
          <MobileFact label="Enhet">{unit}</MobileFact>
          {article.groupName && <MobileFact label="Varugrupp">{article.groupName}</MobileFact>}
        </div>
      </section>

      <div className={`${styles.numbers} ${service ? own.numbersOne : ""}`}>
        {!service && (
          <div className={styles.numberBox}>
            <span className={own.numberLabel}>I lager</span>
            <div className={styles.numberValue}>
              {figures.onHand !== null ? formatQuantity(figures.onHand) : "–"}
              <span className={own.numberUnit}>{unit}</span>
            </div>
            {figures.blocked > 0 && <span className={own.numberSignal}>+ {formatQuantity(figures.blocked)} på spärrade platser</span>}
          </div>
        )}
        {!service && (
          <div className={styles.numberBox}>
            <span className={own.numberLabel}>Disponibelt</span>
            <div className={`${styles.numberValue} ${figures.available !== null && figures.available < 0 ? styles.negative : ""}`}>
              {figures.available !== null ? formatQuantity(figures.available) : "–"}
              <span className={own.numberUnit}>{unit}</span>
            </div>
            <span className={own.numberSignal}>
              {figures.demand !== null && figures.demand > 0
                ? `${formatQuantity(figures.demand)} ${unit} i öppna behov`
                : "Inga öppna behov"}
            </span>
          </div>
        )}
        <div className={styles.numberBox}>
          <span className={own.numberLabel}>Inkommande</span>
          <div className={styles.numberValue}>
            {figures.supply !== null ? formatQuantity(figures.supply) : "–"}
            <span className={own.numberUnit}>{unit}</span>
          </div>
          <span className={own.numberSignal}>
            {figures.firstSupplyDate ? (
              <>
                Första <span className={own.nowrap}>{figures.firstSupplyDate}</span>
              </>
            ) : figures.supply ? (
              ""
            ) : (
              "Inget på väg"
            )}
          </span>
        </div>
      </div>

      {!service && (
        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>Per lagerplats</h2>
          {balances === null ? (
            <p className={styles.muted}>Kunde inte läsa saldot just nu.</p>
          ) : held.length === 0 ? (
            <p className={styles.muted}>Inget i lager.</p>
          ) : (
            <MobileList label="Per lagerplats">
              {held.map((b) => (
                <MobileRow
                  key={b.locationId ?? "none"}
                  href={placeLinks && b.locationId ? `/mobil/lagerplats/${b.locationId}` : undefined}
                  title={b.locationName ? placeLabels.place(b.warehouseName, b.locationName) : "Ingen plats"}
                  note={b.locationBlocked ? <StatusPill status="delayed" label="Spärrad" compact /> : undefined}
                  end={
                    <span className={`${own.quantity} ${Number(b.quantityOnHand) < 0 ? styles.negative : ""}`}>
                      {formatQuantity(b.quantityOnHand)} {unit}
                    </span>
                  }
                />
              ))}
            </MobileList>
          )}
        </section>
      )}

      {overview && (
        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>På väg in och ut</h2>
          {overviewRows.length === 0 ? (
            <p className={styles.muted}>Inga öppna behov eller inkommande.</p>
          ) : (
            <>
              <MobileList label="På väg in och ut">
                {overviewRows.slice(0, OVERVIEW_ROWS).map((r) => {
                  const href = documentHref(r);
                  const supply = r.quantity > 0;
                  return (
                    <MobileRow
                      key={r.id}
                      href={href && canOpen(href) ? href : undefined}
                      title={`${OVERVIEW_KIND_LABELS[r.kind]} ${r.documentNumber}`}
                      sub={r.partner ?? undefined}
                      note={`${r.date ?? "Inget datum"}${r.isDraft ? " · Utkast" : ""}`}
                      end={
                        <span className={`${own.quantity} ${supply ? styles.positive : styles.negative}`}>
                          {supply ? "+" : "−"}
                          {formatQuantity(Math.abs(r.quantity))} {unit}
                        </span>
                      }
                    />
                  );
                })}
              </MobileList>
              {overviewRows.length > OVERVIEW_ROWS && (
                <p className={styles.muted}>{overviewRows.length - OVERVIEW_ROWS} rader till — se Artikelöversikten i hela Nav.</p>
              )}
            </>
          )}
        </section>
      )}

      {files.length > 1 && (
        <section className={styles.section} id="ritningar">
          <h2 className={styles.sectionTitle}>Ritningar och filer</h2>
          <div className={own.files}>
            {files.map((f) => (
              <ArticleFileLink key={f.id} articleId={article.id} file={f} className={own.fileLink}>
                <FileText size={18} strokeWidth={2} aria-hidden="true" />
                {f.drawingNumber ? `${f.drawingNumber}${f.revision ? ` rev ${f.revision}` : ""} · ${f.filename}` : f.filename}
              </ArticleFileLink>
            ))}
          </div>
        </section>
      )}

      <LabelPrintDialog
        open={labelOpen}
        onClose={() => setLabelOpen(false)}
        endpoint="/api/v1/articles/labels"
        idsKey="articleIds"
        ids={[article.id]}
        title="Skriv ut artikeletikett"
      />
    </MobileScreen>
  );
}
