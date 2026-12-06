"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArticlePicker } from "../../ui/ArticlePicker";
import { ScanInput } from "../../ui/ScanInput";
import { StatusPill } from "../../ui/StatusPill";
import { BatchSelect, useBatchBalances } from "../../stock/BatchSelect";
import { SerialCellPicker } from "../../stock/SerialNumbers";
import { usePlaceLabels } from "../../stock/WarehouseMode";
import { apiFetch } from "../../../lib/api";
import { BATCH_AUTO } from "../../../lib/batch";
import { apiErrorMessage } from "../../../lib/errorMessages";
import { formatQuantity } from "../../../lib/format";
import { transferDefaultQuantity, transferDoneText, transferRowBody, transferTracking } from "../../../lib/stockTransfer";
import type { Paged, ScanMatch, StockBalance, StockLocation, StockTransferResult } from "../../../lib/types";
import { MobileList, MobileNotice, MobileRow, MobileScreen } from "../MobileScreen";
import { MobileStepper } from "../MobileStepper";
import { useMobileScan } from "../article/useMobileScan";
import styles from "../Mobile.module.css";
import own from "./MobileTransfer.module.css";

export interface TransferArticle {
  id: string;
  articleNumber: string;
  name: string;
  // The base unit when known (a batch scan does not say; the balance does).
  unit?: string;
}

type Notice = { tone: "ok" | "warn" | "error"; text: string };

const SCAN_KINDS = ["article", "batch", "location"] as const;

function useBalances(query: string | null, tick: number): { rows: StockBalance[] | null; error: string | null } {
  const [state, setState] = useState<{ query: string | null; rows: StockBalance[] | null; error: string | null }>({
    query: null,
    rows: null,
    error: null,
  });
  useEffect(() => {
    if (query === null) return;
    let cancelled = false;
    apiFetch<Paged<StockBalance>>(`/api/v1/stock/balances?${query}&limit=1000`)
      .then((page) => {
        if (!cancelled) setState({ query, rows: page.rows, error: null });
      })
      .catch((err: unknown) => {
        if (!cancelled) setState({ query, rows: [], error: apiErrorMessage(err, "Kunde inte läsa saldot") });
      });
    return () => {
      cancelled = true;
    };
  }, [query, tick]);
  // An answer for another article or place is not this one's.
  return state.query === query && query !== null ? { rows: state.rows, error: state.error } : { rows: null, error: null };
}

// Flytta in the mobile part — Lagerflytt, one article at a time: the article
// (scanned, searched or picked among the place's), Från (the places that hold
// it, with the balance), Antal (the whole balance unless typed — Allt, N st
// puts it back), batch or serienummer as Lagerflytt asks, Till (any active
// place) and one POST /stock/transfers. Scanning a lagerplats' label fills
// Från first, then Till. The rules are Lagerflytt's (lib/stockTransfer.ts).
export function MobileTransfer({
  locations,
  initialArticle,
  initialFromId,
}: {
  locations: StockLocation[];
  initialArticle: TransferArticle | null;
  initialFromId: string | null;
}) {
  const placeLabels = usePlaceLabels();
  const [article, setArticle] = useState<TransferArticle | null>(initialArticle);
  const [fromId, setFromId] = useState<string | null>(initialFromId);
  const [toId, setToId] = useState("");
  // null = the default (the whole balance, a chosen batch's or the picked numbers').
  const [typedQuantity, setTypedQuantity] = useState<string | null>(null);
  const [batchChoice, setBatchChoice] = useState(BATCH_AUTO);
  const [serialChoice, setSerialChoice] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [tick, setTick] = useState(0);
  // The place was chosen before the article (?fran=, a scanned label): after
  // a move the place's articles are listed again for the next one.
  const placeFirst = useRef(initialFromId !== null && initialArticle === null);

  const articleBalances = useBalances(article ? `articleId=${article.id}` : null, tick);
  const placeBalances = useBalances(!article && fromId ? `locationId=${fromId}` : null, tick);
  const fromChoices = useMemo(
    () => (articleBalances.rows ?? []).filter((b) => b.locationId !== null && Number(b.quantityOnHand) > 0),
    [articleBalances.rows],
  );
  const source = article && fromId ? (fromChoices.find((b) => b.locationId === fromId) ?? null) : null;
  const fromLocation = locations.find((l) => l.id === fromId) ?? null;
  const unit = source?.unitCode ?? article?.unit ?? "";

  const { rows: batchRows, reload: reloadBatches } = useBatchBalances(article ? [article.id] : []);
  const tracking = useMemo(() => transferTracking(batchRows), [batchRows]);
  const serial = article !== null && tracking.serialIds.has(article.id);
  const batchTracked = article !== null && tracking.batchTrackedIds.has(article.id);

  const allQuantity = source
    ? transferDefaultQuantity(
        { articleId: source.articleId, batchChoice, serialChoice, quantityOnHand: source.quantityOnHand },
        { batchRows, tracking, fromLocationId: fromId },
      )
    : "";
  const quantity = typedQuantity ?? allQuantity;
  const quantityNumber = Number(quantity);
  const quantityValid = quantity !== "" && Number.isFinite(quantityNumber) && quantityNumber > 0;

  // One place holds the article: it is Från.
  useEffect(() => {
    if (article && articleBalances.rows && fromId === null && fromChoices.length === 1) setFromId(fromChoices[0]!.locationId);
  }, [article, articleBalances.rows, fromChoices, fromId]);

  // The chosen place does not hold the article (a ?fran= with another
  // article, a place chosen before the article was scanned).
  const placeName = placeLabels.place;
  useEffect(() => {
    if (!article || !articleBalances.rows || fromId === null || source) return;
    const name = fromLocation ? placeName(fromLocation.warehouseName, fromLocation.name) : "lagerplatsen";
    setNotice({ tone: "warn", text: `${article.articleNumber} finns inte i lager på ${name}.` });
    setFromId(null);
  }, [article, articleBalances.rows, fromId, source, fromLocation, placeName]);

  function resetAmounts() {
    setTypedQuantity(null);
    setBatchChoice(BATCH_AUTO);
    setSerialChoice([]);
  }

  function chooseArticle(next: TransferArticle | null, preset?: { batchId?: string; serialId?: string }) {
    if (next && !article && fromId === null) placeFirst.current = false;
    setArticle(next);
    resetAmounts();
    if (preset?.batchId) setBatchChoice(preset.batchId);
    if (preset?.serialId) setSerialChoice([preset.serialId]);
    setError(null);
  }

  function chooseFrom(id: string | null) {
    if (id && !article && fromId === null) placeFirst.current = true;
    setFromId(id);
    resetAmounts();
    if (id && id === toId) setToId("");
    setError(null);
  }

  function placeScanned(m: Extract<ScanMatch, { kind: "location" }>) {
    if (!locations.some((l) => l.id === m.id)) {
      setNotice({ tone: "warn", text: `${m.name} är inaktiv och kan inte väljas.` });
      return;
    }
    if (fromId === null) {
      if (article && articleBalances.rows && !fromChoices.some((b) => b.locationId === m.id)) {
        setNotice({ tone: "warn", text: `${article.articleNumber} finns inte i lager på ${m.name}.` });
        return;
      }
      chooseFrom(m.id);
      setNotice({ tone: "ok", text: `Från: ${m.name}. Skanna nästa etikett för Till.` });
      return;
    }
    if (m.id === fromId) {
      setNotice({ tone: "warn", text: `${m.name} är lagerplatsen du flyttar från.` });
      return;
    }
    setToId(m.id);
    setNotice({ tone: "ok", text: `Till: ${m.name}.` });
  }

  const scanner = useMobileScan(SCAN_KINDS, (found, code) => {
    const places = found.filter((m): m is Extract<ScanMatch, { kind: "location" }> => m.kind === "location");
    const articles = found.filter((m) => m.kind === "article" || m.kind === "batch");
    if (places.length === 1 && articles.length === 0) {
      placeScanned(places[0]!);
      return;
    }
    if (articles.length === 1 && places.length === 0) {
      const m = articles[0]!;
      if (m.kind === "article") {
        chooseArticle({ id: m.id, articleNumber: m.articleNumber, name: m.name, unit: m.unitCode });
      } else if (m.kind === "batch") {
        chooseArticle(
          { id: m.articleId, articleNumber: m.articleNumber, name: m.articleName },
          m.batchKind === "serial" ? { serialId: m.id } : { batchId: m.id },
        );
      }
      setNotice(null);
      return;
    }
    setNotice({ tone: "warn", text: `${code} ger flera träffar — välj i listorna nedan.` });
  });

  async function transfer() {
    setError(null);
    setNotice(null);
    if (!article || !source || fromId === null) return;
    if (!toId) {
      setError("Välj en lagerplats att flytta till.");
      return;
    }
    const row = transferRowBody({ articleId: article.id, batchChoice, serialChoice, quantity }, tracking);
    if (!(row.quantity > 0)) {
      setError("Ange ett antal att flytta.");
      return;
    }
    setBusy(true);
    try {
      const result = await apiFetch<StockTransferResult>("/api/v1/stock/transfers", {
        method: "POST",
        body: JSON.stringify({ fromLocationId: fromId, toLocationId: toId, note: note || undefined, rows: [row] }),
      });
      setNotice({
        tone: "ok",
        text: transferDoneText(result, { quantityText: formatQuantity(row.quantity), unit, articleNumber: article.articleNumber }),
      });
      const emptied = result.deactivatedSourceLocation || row.quantity >= Number(source.quantityOnHand);
      resetAmounts();
      setNote("");
      setToId("");
      reloadBatches();
      setTick((t) => t + 1);
      if (placeFirst.current && !result.deactivatedSourceLocation) {
        // The next article from the same place.
        setArticle(null);
      } else if (emptied) {
        setFromId(null);
        if (placeFirst.current) setArticle(null);
      }
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte genomföra flytten"));
    } finally {
      setBusy(false);
    }
  }

  const toOptions = locations.filter((l) => l.id !== fromId);
  const placeArticles = (placeBalances.rows ?? []).filter((b) => Number(b.quantityOnHand) > 0);

  return (
    <MobileScreen
      title="Flytta"
      subtitle="Lagerflytt"
      back="/mobil"
      bottom={
        <button
          type="button"
          className={styles.primary}
          disabled={busy || !source || !quantityValid || !toId}
          onClick={() => void transfer()}
        >
          {busy ? "Flyttar…" : source && quantityValid ? `Flytta ${formatQuantity(quantityNumber)} ${unit}` : "Flytta"}
        </button>
      }
    >
      <div className={styles.section}>
        <span className={styles.label}>Skanna</span>
        <ScanInput onScan={(code) => void scanner.scan(code)} placeholder="Artikel eller lagerplatsens etikett" />
        {scanner.busy && <p className={styles.muted}>Söker…</p>}
        {scanner.message && <MobileNotice tone={scanner.message.tone}>{scanner.message.text}</MobileNotice>}
        {notice && <MobileNotice tone={notice.tone}>{notice.text}</MobileNotice>}
      </div>

      {/* Artikel */}
      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>Artikel</h2>
        {article ? (
          <div className={styles.card}>
            <div className={styles.cardTitleRow}>
              <span className={own.chosen}>
                <strong>{article.articleNumber}</strong>
                <span className={styles.muted}>{article.name}</span>
              </span>
              <button type="button" className={styles.textButton} onClick={() => chooseArticle(null)}>
                Byt
              </button>
            </div>
          </div>
        ) : (
          <>
            {fromId !== null && (
              <>
                {placeBalances.error && <MobileNotice tone="error">{placeBalances.error}</MobileNotice>}
                {placeBalances.rows === null ? (
                  <p className={styles.muted}>Läser platsens saldo…</p>
                ) : placeArticles.length === 0 ? (
                  <p className={styles.muted}>Lagerplatsen har inget saldo att flytta.</p>
                ) : (
                  <MobileList label="Artiklar på platsen">
                    {placeArticles.map((b) => (
                      <MobileRow
                        key={b.articleId}
                        onClick={() =>
                          chooseArticle({ id: b.articleId, articleNumber: b.articleNumber, name: b.articleName, unit: b.unitCode })
                        }
                        title={b.articleNumber}
                        sub={b.articleName}
                        end={
                          <span className={own.quantity}>
                            {formatQuantity(b.quantityOnHand)} {b.unitCode}
                          </span>
                        }
                      />
                    ))}
                  </MobileList>
                )}
              </>
            )}
            <div className={`${styles.field} ${own.touchField}`}>
              <label className={styles.label} htmlFor="mobile-transfer-article">
                {fromId !== null ? "Eller sök artikel" : "Sök artikel"}
              </label>
              <ArticlePicker
                id="mobile-transfer-article"
                value={null}
                onChange={(a) => {
                  if (a) chooseArticle({ id: a.id, articleNumber: a.articleNumber, name: a.name, unit: a.unit });
                }}
              />
            </div>
          </>
        )}
      </section>

      {/* Från */}
      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>Från</h2>
        {fromId !== null && (source || !article) ? (
          <div className={styles.card}>
            <div className={styles.cardTitleRow}>
              <span className={own.chosen}>
                <strong>{fromLocation ? placeLabels.place(fromLocation.warehouseName, fromLocation.name) : "Lagerplats"}</strong>
                {source && (
                  <span className={styles.muted}>
                    Saldo {formatQuantity(source.quantityOnHand)} {unit}
                  </span>
                )}
              </span>
              {source?.locationBlocked && <StatusPill status="delayed" label="Spärrad" compact />}
              <button type="button" className={styles.textButton} onClick={() => chooseFrom(null)}>
                Byt
              </button>
            </div>
          </div>
        ) : article ? (
          <>
            {articleBalances.error && <MobileNotice tone="error">{articleBalances.error}</MobileNotice>}
            {articleBalances.rows === null ? (
              <p className={styles.muted}>Läser saldot…</p>
            ) : fromChoices.length === 0 ? (
              <p className={styles.muted}>{article.articleNumber} har inget saldo att flytta.</p>
            ) : (
              <MobileList label="Lagerplatser med saldo">
                {fromChoices.map((b) => (
                  <MobileRow
                    key={b.locationId}
                    onClick={() => chooseFrom(b.locationId)}
                    title={placeLabels.place(b.warehouseName, b.locationName ?? "")}
                    note={b.locationBlocked ? <StatusPill status="delayed" label="Spärrad" compact /> : undefined}
                    end={
                      <span className={own.quantity}>
                        {formatQuantity(b.quantityOnHand)} {b.unitCode}
                      </span>
                    }
                  />
                ))}
              </MobileList>
            )}
          </>
        ) : (
          <p className={styles.muted}>Skanna eller sök artikeln — eller skanna lagerplatsen du flyttar från.</p>
        )}
      </section>

      {source && article && (
        <>
          <section className={styles.section}>
            <h2 className={styles.sectionTitle}>
              <label htmlFor="mobile-transfer-quantity">Antal</label>
            </h2>
            <div className={own.quantityRow}>
              <MobileStepper id="mobile-transfer-quantity" value={quantity} onChange={setTypedQuantity} unit={unit} />
              <button type="button" className={own.chip} aria-pressed={quantity === allQuantity} onClick={() => setTypedQuantity(null)}>
                Allt, {formatQuantity(allQuantity)} {unit}
              </button>
            </div>
            {serial && (
              <div className={`${styles.field} ${own.touchField}`}>
                <span className={styles.label}>Serienummer</span>
                <SerialCellPicker
                  ariaLabel={`Serienummer — ${article.articleNumber}`}
                  rows={batchRows}
                  articleId={article.id}
                  locationId={fromId}
                  value={serialChoice}
                  onChange={(next) => {
                    setSerialChoice(next);
                    // The amount follows the picked numbers again.
                    setTypedQuantity(null);
                  }}
                />
              </div>
            )}
            {batchTracked && (
              <div className={`${styles.field} ${own.touchField}`}>
                <label className={styles.label} htmlFor="mobile-transfer-batch">
                  Batch
                </label>
                <BatchSelect
                  id="mobile-transfer-batch"
                  size="md"
                  rows={batchRows}
                  articleId={article.id}
                  locationId={fromId}
                  value={batchChoice}
                  onChange={setBatchChoice}
                />
              </div>
            )}
          </section>

          <section className={styles.section}>
            <div className={styles.field}>
              <label className={styles.sectionTitle} htmlFor="mobile-transfer-to">
                Till
              </label>
              <select id="mobile-transfer-to" className={styles.select} value={toId} onChange={(e) => setToId(e.target.value)}>
                <option value="">Välj lagerplats…</option>
                {toOptions.map((l) => (
                  <option key={l.id} value={l.id}>
                    {placeLabels.option(l)}
                  </option>
                ))}
              </select>
              <span className={styles.muted}>Eller skanna lagerplatsens etikett.</span>
            </div>
          </section>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="mobile-transfer-note">
              Anteckning
            </label>
            <input
              id="mobile-transfer-note"
              className={styles.input}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="T.ex. orsak till flytten"
            />
          </div>
        </>
      )}

      {error && <MobileNotice tone="error">{error}</MobileNotice>}
    </MobileScreen>
  );
}
