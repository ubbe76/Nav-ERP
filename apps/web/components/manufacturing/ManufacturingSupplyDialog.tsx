"use client";

import { useEffect, useRef, useState } from "react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { FormActions, FormError, FormNotice } from "../ui/Form";
import { HelpLink } from "../ui/HelpLink";
import { SectionHeading } from "../ui/SectionHeading";
import { SupplyGroupsSection, SupplyNotes, SupplyResult, SupplyStockSection, SupplyWithoutSupplier } from "../supply/SupplySections";
import { useCan } from "../PermissionsProvider";
import { apiFetch, ApiError } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import { formatQuantity } from "../../lib/format";
import {
  manufacturingSupplyPayload,
  supplyButtonLabel,
  supplyHasWork,
  supplyHintText,
  supplyPermissionProblem,
  type CreateManufacturingSupplyResult,
  type ManufacturingSupplyPreview,
} from "../../lib/supply";
import styles from "./Pegging.module.css";

interface Props {
  open: boolean;
  onClose: () => void;
  orderId: string;
  onCreated: () => void;
}

// Skapa det som saknas on the TO card (KO → TO → inköp, etapp 2): what the
// TO still lacks, made and bought in ONE action — the semi-finished TOs (the
// whole structure down, children before parents), the bought material per
// supplier (on the supplier's oldest open draft or a new one) and the lego
// operations of the TO and the new TOs. Lagerstyrda articles are the
// behovsberäkning's: shown, with its own refills to tick (off by default).
// Everything is the server's; the dialog shows and sends back what it showed.
export function ManufacturingSupplyDialog(props: Props) {
  return (
    <Modal open={props.open} onClose={props.onClose} title="Skapa det som saknas" wide>
      {props.open && <ManufacturingSupplyForm {...props} />}
    </Modal>
  );
}

function ManufacturingSupplyForm({ onClose, orderId, onCreated }: Props) {
  const can = useCan();
  const canMakeOrders = can(["tillverkning"]);
  const canBuy = can(["inkop", "tillverkning"]);
  const [preview, setPreview] = useState<ManufacturingSupplyPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [changedNotice, setChangedNotice] = useState(false);
  const [pending, setPending] = useState(false);
  const [refillKeys, setRefillKeys] = useState<Set<string>>(new Set());
  const [created, setCreated] = useState<CreateManufacturingSupplyResult | null>(null);
  // One write at a time: the ref closes the gap before `pending` renders.
  const inFlight = useRef(false);

  // A new preview (the first, or a 409's) resets the refills ticked on it.
  function adopt(next: ManufacturingSupplyPreview) {
    setPreview(next);
    setRefillKeys(new Set());
  }

  useEffect(() => {
    let cancelled = false;
    apiFetch<ManufacturingSupplyPreview>(`/api/v1/manufacturing-orders/${orderId}/supply?withRefills=true`)
      .then((p) => {
        if (!cancelled) adopt(p);
      })
      .catch((err) => {
        if (!cancelled) setError(apiErrorMessage(err, "Kunde inte räkna vad som saknas"));
      });
    return () => {
      cancelled = true;
    };
  }, [orderId]);

  async function submit() {
    if (!preview || inFlight.current) return;
    inFlight.current = true;
    setError(null);
    setChangedNotice(false);
    setPending(true);
    try {
      const res = await apiFetch<CreateManufacturingSupplyResult>(`/api/v1/manufacturing-orders/${orderId}/supply`, {
        method: "POST",
        body: JSON.stringify(manufacturingSupplyPayload(preview, refillKeys)),
      });
      setCreated(res);
      onCreated();
    } catch (err) {
      // supply-changed: the 409 body carries the fresh preview — shown in
      // place of the old one, the refills reset.
      const body = err instanceof ApiError && err.status === 409 ? (err.body as { code?: string; result?: ManufacturingSupplyPreview } | undefined) : undefined;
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
  const permission = preview ? supplyPermissionProblem(preview, { makeOrders: canMakeOrders, buy: canBuy }, "Tillverkning") : null;

  return (
    <>
      <div className={styles.intro}>
        <span>
          Halvfabrikat, material och lego som tillverkningsordern saknar, i ett svep. Inköpen blir utkast — granska och skicka dem som vanligt.
        </span>
        <HelpLink chapter="tillverkning" anchor="skapa-det-som-saknas" label="Hjälp om Skapa det som saknas" />
      </div>
      <FormError margin="below">{error}</FormError>
      {changedNotice && <FormNotice role="status">Läget har ändrats sedan förhandsvisningen — den har räknats om. Kontrollera och försök igen.</FormNotice>}
      {!preview && !error && <p>Räknar…</p>}

      {preview && (
        <>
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
                          <span className={styles.label}>Färdigdatum </span>
                          {m.dueDate ?? "saknar datum"}
                          {m.late && <span className={styles.late}> · hinner inte</span>}
                        </span>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
          <SupplyGroupsSection groups={preview.groups} kind="purchase" />
          <SupplyGroupsSection groups={preview.groups} kind="subcontract" ownOrderNumber={preview.orderNumber} />
          <SupplyStockSection
            stock={preview.stock}
            owner="Tillverkningsordern"
            refillKeys={refillKeys}
            setRefillKeys={setRefillKeys}
            canBuy={canBuy}
            canMakeRefill={canMakeOrders}
            pending={pending}
          />
          <SupplyWithoutSupplier items={preview.withoutSupplier} />
          <SupplyNotes notes={preview.notes} />
          {!work && !refillSelected && <p>Tillverkningsordern saknar inget som skapas här.</p>}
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

// The TO card's line, as on the kundorder: what lacks an order, read with
// the card and again when the card changes (router.refresh). Without the
// refills — the dialog reads those. Nothing missing, or a failed read, shows
// nothing.
export function ManufacturingSupplyHint({ orderId, refreshKey, onOpen }: { orderId: string; refreshKey: unknown; onOpen: () => void }) {
  const [counts, setCounts] = useState<ManufacturingSupplyPreview["counts"] | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    const mine = ++seq.current;
    apiFetch<ManufacturingSupplyPreview>(`/api/v1/manufacturing-orders/${orderId}/supply`)
      .then((p) => {
        if (mine === seq.current) setCounts(p.counts);
      })
      .catch(() => {
        if (mine === seq.current) setCounts(null);
      });
  }, [orderId, refreshKey]);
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
