"use client";

import { useEffect, useRef, useState } from "react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { Checkbox } from "../ui/Field";
import { FormActions, FormError, FormNotice } from "../ui/Form";
import { HelpLink } from "../ui/HelpLink";
import { SectionHeading } from "../ui/SectionHeading";
import { SupplyGroupsSection, SupplyNotes, SupplyResult, SupplyStockSection, SupplyWithoutSupplier } from "../supply/SupplySections";
import { useCan } from "../PermissionsProvider";
import { apiFetch, ApiError } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import { formatQuantity } from "../../lib/format";
import { defaultLockPlans, promiseHeadline, UNLOCKED_HINT, wishLine } from "../../lib/deliveryTimeCheck";
import {
  SUPPLY_ROW_LABELS,
  defaultSetDeliveryDate,
  supplyButtonLabel,
  supplyHasWork,
  supplyHintText,
  supplyPayload,
  supplyPermissionProblem,
  type CreateSupplyResult,
  type SupplyPreview,
} from "../../lib/supply";
import styles from "../manufacturing/Pegging.module.css";

interface Props {
  open: boolean;
  onClose: () => void;
  salesOrderId: string;
  onCreated: () => void;
}

// Skapa det som saknas (KO → TO → inköp, etapp 1): what the kundorder still
// lacks, made and bought in ONE action — the TO tree (the reservation's),
// the bought rows per supplier (on the supplier's oldest open draft or a new
// one) and the lego operations of the new TOs. Lagerstyrda articles are the
// behovsberäkning's: shown, with its own refill proposals to tick (off by
// default). Everything is the server's; the dialog shows and sends back what
// it showed.
export function SupplyDialog(props: Props) {
  return (
    <Modal open={props.open} onClose={props.onClose} title="Skapa det som saknas" wide>
      {props.open && <SupplyForm {...props} />}
    </Modal>
  );
}

function SupplyForm({ onClose, salesOrderId, onCreated }: Props) {
  const can = useCan();
  const canMakeOrders = can(["forsaljning", "tillverkning"]);
  const canBuy = can(["inkop", "tillverkning"]);
  const canMakeRefill = can(["tillverkning"]);
  const [preview, setPreview] = useState<SupplyPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [changedNotice, setChangedNotice] = useState(false);
  const [pending, setPending] = useState(false);
  // Lås dagarna: the user's own choice wins over the default, which follows
  // the verdict and Sätt orderns leveransdatum (B2, defaultLockPlans).
  const [lockChoice, setLockChoice] = useState<boolean | null>(null);
  const [setDate, setSetDate] = useState(false);
  const [refillKeys, setRefillKeys] = useState<Set<string>>(new Set());
  const [created, setCreated] = useState<CreateSupplyResult | null>(null);
  // One write at a time: the ref closes the gap before `pending` renders.
  const inFlight = useRef(false);

  // A new preview (the first, or a 409's) resets the choices that hang on it.
  function adopt(next: SupplyPreview) {
    setPreview(next);
    setSetDate(defaultSetDeliveryDate(next));
    setLockChoice(null);
    setRefillKeys(new Set());
  }

  useEffect(() => {
    let cancelled = false;
    apiFetch<SupplyPreview>(`/api/v1/sales-orders/${salesOrderId}/supply?withRefills=true`)
      .then((p) => {
        if (!cancelled) adopt(p);
      })
      .catch((err) => {
        if (!cancelled) setError(apiErrorMessage(err, "Kunde inte räkna vad som saknas"));
      });
    return () => {
      cancelled = true;
    };
  }, [salesOrderId]);

  const lockPlans = lockChoice ?? defaultLockPlans(preview?.promise, setDate);

  async function submit() {
    if (!preview || inFlight.current) return;
    inFlight.current = true;
    setError(null);
    setChangedNotice(false);
    setPending(true);
    try {
      const res = await apiFetch<CreateSupplyResult>(`/api/v1/sales-orders/${salesOrderId}/supply`, {
        method: "POST",
        body: JSON.stringify(supplyPayload(preview, { lockPlans, setDeliveryDate: setDate, refillKeys })),
      });
      setCreated(res);
      onCreated();
    } catch (err) {
      // supply-changed: the 409 body carries the fresh preview — shown in
      // place of the old one, the choices reset.
      const body = err instanceof ApiError && err.status === 409 ? (err.body as { code?: string; result?: SupplyPreview } | undefined) : undefined;
      if (body?.code === "supply-changed" && body.result) {
        adopt(body.result);
        setChangedNotice(true);
      } else {
        setError(apiErrorMessage(err, "Kunde inte skapa det som saknas"));
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  if (created) return <SupplyResult result={created} onClose={onClose} canBuy={canBuy} />;

  const work = preview ? supplyHasWork(preview) : false;
  const refillSelected = refillKeys.size > 0;
  const permission = preview ? supplyPermissionProblem(preview, { makeOrders: canMakeOrders, buy: canBuy }) : null;
  const lateDate = preview && preview.deliveryDate !== null && preview.promisedDeliveryDate !== null && preview.deliveryDate > preview.promisedDeliveryDate;

  return (
    <>
      <div className={styles.intro}>
        <span>
          Tillverkningsordrar och inköp för det ordern saknar, i ett svep. Inköpen blir utkast — granska och skicka dem som vanligt.
        </span>
        <HelpLink chapter="forsaljning" anchor="skapa-det-som-saknas" label="Hjälp om Skapa det som saknas" />
      </div>
      <FormError margin="below">{error}</FormError>
      {changedNotice && <FormNotice role="status">Läget har ändrats sedan förhandsvisningen — den har räknats om. Kontrollera och försök igen.</FormNotice>}
      {!preview && !error && <p>Räknar…</p>}

      {preview && (
        <>
          {/* Håller / Håller inte when the order has a date (the check's own words). */}
          {preview.promise ? (
            <p className={`${styles.surplus} ${preview.promise.holds ? "" : styles.late}`}>{promiseHeadline(preview.promise, preview.usesAlternatives)}</p>
          ) : (
            <p className={styles.surplus}>
              <span className={styles.label}>Beräknad leverans </span>
              {preview.deliveryDate ?? "inget datum inom två år"}
              {preview.promisedDeliveryDate && (
                <span className={lateDate ? styles.late : styles.muted}> · lovat {preview.promisedDeliveryDate}</span>
              )}
            </p>
          )}
          {/* Kundens önskade datum, when it differs from Leveransdatum. */}
          {preview.wish && <p className={`${styles.muted} ${preview.wish.holds ? "" : styles.late}`}>{wishLine(preview.wish)}</p>}

          <SectionHeading>Orderns rader</SectionHeading>
          <ul className={styles.list}>
            {preview.rows.map((r) => (
              <li key={r.rowKey} className={styles.item}>
                <div className={styles.itemBody}>
                  <div>
                    <strong>{r.articleNumber}</strong> · {r.articleName}
                  </div>
                  <div className={styles.dates}>
                    <span>
                      <span className={styles.label}>Antal </span>
                      {formatQuantity(r.quantity)}
                    </span>
                    <span>{SUPPLY_ROW_LABELS[r.supply]}</span>
                    {r.readyDate && (
                      <span>
                        <span className={styles.label}>Klar </span>
                        {r.readyDate}
                      </span>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>

          {preview.manufacture.length > 0 && (
            <>
              <SectionHeading>Tillverkas ({preview.manufacture.length} TO)</SectionHeading>
              <ul className={styles.list}>
                {preview.manufacture.map((m) => (
                  <li key={m.key} className={styles.item} style={{ marginLeft: Math.min(m.level - 1, 4) * 16 }}>
                    <div className={styles.itemBody}>
                      <div>
                        <strong>{m.articleNumber}</strong> · {m.articleName}
                      </div>
                      <div className={styles.dates}>
                        <span>
                          <span className={styles.label}>Antal </span>
                          {formatQuantity(m.quantity)}
                        </span>
                        <span>
                          <span className={styles.label}>Klar </span>
                          {m.readyDate}
                        </span>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}

          <SupplyGroupsSection groups={preview.groups} kind="purchase" />
          <SupplyGroupsSection groups={preview.groups} kind="subcontract" />
          <SupplyStockSection
            stock={preview.stock}
            owner="Ordern"
            refillKeys={refillKeys}
            setRefillKeys={setRefillKeys}
            canBuy={canBuy}
            canMakeRefill={canMakeRefill}
            pending={pending}
          />
          <SupplyWithoutSupplier items={preview.withoutSupplier} />
          <SupplyNotes notes={preview.notes} />

          {!work && !refillSelected && <p>Ordern saknar inget som skapas här.</p>}

          {(work || refillSelected) && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, margin: "var(--space-3) 0" }}>
              {preview.manufacture.length > 0 && (
                <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Checkbox checked={lockPlans} disabled={pending} onChange={(e) => setLockChoice(e.target.checked)} />
                  Lås dagarna så att leveransdatumet håller
                </label>
              )}
              {preview.manufacture.length > 0 && !lockPlans && !setDate && preview.promise?.holds && (
                <span className={styles.muted}>{UNLOCKED_HINT}</span>
              )}
              {preview.deliveryDate !== null && preview.deliveryDate !== preview.promisedDeliveryDate && (
                <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Checkbox checked={setDate} disabled={pending} onChange={(e) => setSetDate(e.target.checked)} />
                  Sätt orderns leveransdatum till {preview.deliveryDate}
                </label>
              )}
            </div>
          )}
          {permission && <FormNotice>{permission}</FormNotice>}
        </>
      )}

      <FormActions>
        <Button type="button" variant="secondary" onClick={onClose}>
          Avbryt
        </Button>
        {preview && (work || refillSelected) && (
          <Button type="button" disabled={pending || permission !== null} onClick={submit}>
            {pending ? "Skapar…" : work ? supplyButtonLabel(preview) : "Skapa påfyllnad"}
          </Button>
        )}
      </FormActions>
    </>
  );
}

// The kundorder card's line (the user's choice 2026-12-01: no automation,
// a line saying what lacks an order): read with the card and again when the
// card's rows change (router.refresh). Without the refills — the dialog reads
// those. Nothing missing, or a failed read, shows nothing.
export function SupplyHint({ salesOrderId, refreshKey, onOpen }: { salesOrderId: string; refreshKey: unknown; onOpen: () => void }) {
  const [counts, setCounts] = useState<SupplyPreview["counts"] | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    const mine = ++seq.current;
    apiFetch<SupplyPreview>(`/api/v1/sales-orders/${salesOrderId}/supply`)
      .then((p) => {
        if (mine === seq.current) setCounts(p.counts);
      })
      .catch(() => {
        if (mine === seq.current) setCounts(null);
      });
  }, [salesOrderId, refreshKey]);
  const text = counts ? supplyHintText(counts) : null;
  if (!text) return null;
  return (
    <FormNotice>
      <span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <span>{text}</span>
        <Button type="button" variant="ghost" size="small" onClick={onOpen}>
          Skapa det som saknas…
        </Button>
      </span>
    </FormNotice>
  );
}
