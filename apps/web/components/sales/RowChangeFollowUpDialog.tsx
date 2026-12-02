"use client";

import { useState } from "react";
import { apiFetch, ApiError } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import {
  quantityText,
  reductionLine,
  reductionMinimumText,
  replanLine,
  type FollowUpReduction,
  type FollowUpReplan,
  type SalesFollowUp,
} from "../../lib/salesFollowUp";
import { Button } from "../ui/Button";
import { Input } from "../ui/Field";
import { FormActions, FormError, FormNotice } from "../ui/Form";
import { GatedLink } from "../ui/GatedLink";
import { HelpLink } from "../ui/HelpLink";
import { Modal } from "../ui/Modal";
import type { ReplanStructureTarget } from "../planning/ReplanStructureDialog";
import styles from "./SalesFollowUp.module.css";

// Kundorderns ändringar följer med (KO → TO → inköp etapp 5), after a row's
// Ändra or a new date on the order: Minska tillverkningsordern when the
// row's TOs now make more than it asks for, Planera om strukturen when a
// TO is due on another day than the row must leave us. Nav suggests, the
// user decides per order — nothing happens before a button is pressed.

export interface RowChangeFollowUp {
  followUp: SalesFollowUp;
  reductions: FollowUpReduction[];
  replans: FollowUpReplan[];
}

export function RowChangeFollowUpDialog({
  target,
  onClose,
  onReplan,
  onChanged,
}: {
  target: RowChangeFollowUp | null;
  onClose: () => void;
  // Planera om strukturen opens on top (the card owns the dialog).
  onReplan: (target: ReplanStructureTarget) => void;
  onChanged: () => void;
}) {
  return (
    <Modal open={target !== null} onClose={onClose} title="När raden ändras">
      {target && <RowChangeForm key={JSON.stringify(target.followUp.expected) + target.reductions.length} target={target} onClose={onClose} onReplan={onReplan} onChanged={onChanged} />}
    </Modal>
  );
}

type Outcome = { done: string; warnings: string[] } | { error: string };

function RowChangeForm({
  target,
  onClose,
  onReplan,
  onChanged,
}: {
  target: RowChangeFollowUp;
  onClose: () => void;
  onReplan: (target: ReplanStructureTarget) => void;
  onChanged: () => void;
}) {
  const { followUp, reductions, replans } = target;
  const [quantities, setQuantities] = useState<Record<string, string>>(() =>
    Object.fromEntries(reductions.map((r) => [r.manufacturingOrderId, String(r.suggestedQuantity)]))
  );
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({});
  const [pending, setPending] = useState<string | null>(null);
  const rowOf = (rowId: string) => followUp.rows.find((r) => r.rowId === rowId);

  async function reduce(r: FollowUpReduction) {
    setPending(r.manufacturingOrderId);
    try {
      if (r.action === "cancel") {
        await apiFetch(`/api/v1/manufacturing-orders/${r.manufacturingOrderId}/cancel`, { method: "POST" });
        setOutcomes((o) => ({ ...o, [r.manufacturingOrderId]: { done: `${r.orderNumber} är makulerad.`, warnings: [] } }));
      } else {
        const result = await apiFetch<{ order: { quantity: string }; warnings: string[] }>(
          `/api/v1/manufacturing-orders/${r.manufacturingOrderId}/reduce-quantity`,
          { method: "POST", body: JSON.stringify({ quantity: Number(quantities[r.manufacturingOrderId]), expectedQuantity: r.quantity }) }
        );
        setOutcomes((o) => ({
          ...o,
          [r.manufacturingOrderId]: { done: `${r.orderNumber} är minskad till ${quantityText(Number(result.order.quantity))}.`, warnings: result.warnings },
        }));
      }
      onChanged();
    } catch (err) {
      const text =
        err instanceof ApiError && err.code === "mo-quantity-below-reported"
          ? `${apiErrorMessage(err, "")} (minst ${quantityText(Number((err.body as { minimum?: number }).minimum ?? 0))})`
          : apiErrorMessage(err, r.action === "cancel" ? "Kunde inte makulera ordern" : "Kunde inte minska ordern");
      setOutcomes((o) => ({ ...o, [r.manufacturingOrderId]: { error: text } }));
    } finally {
      setPending(null);
    }
  }

  return (
    <>
      <div className={styles.intro}>
        <span>Tillverkningen som gjordes för raden följer inte med av sig själv. Välj vad som ska ändras.</span>
        <HelpLink chapter="forsaljning" anchor="nar-kundordern-andras" label="Hjälp om när kundordern ändras" />
      </div>

      {reductions.length > 0 && (
        <>
          <h3 className={styles.heading}>Minska tillverkningen</h3>
          <ul className={styles.list}>
            {reductions.map((r) => {
              const row = rowOf(r.rowId);
              const outcome = outcomes[r.manufacturingOrderId];
              const minimum = reductionMinimumText(r);
              return (
                <li key={r.manufacturingOrderId} className={styles.item}>
                  <div className={styles.itemBody}>
                    {row && (
                      <span className={styles.note}>
                        Raden {row.articleNumber} är nu {quantityText(row.quantityOrdered)} — tillverkningsordrarna gör {quantityText(row.linkedQuantity)}.
                      </span>
                    )}
                    <span>
                      <GatedLink href={`/tillverkning/ordrar/${r.manufacturingOrderId}`}>{r.orderNumber}</GatedLink>
                      {reductionLine(r).slice(r.orderNumber.length)}
                    </span>
                    {outcome && "done" in outcome ? (
                      <>
                        <FormNotice role="status">{outcome.done}</FormNotice>
                        {outcome.warnings.map((w) => (
                          <span key={w} className={styles.note}>
                            {w}
                          </span>
                        ))}
                      </>
                    ) : (
                      <div className={styles.quantityRow}>
                        {r.action === "reduce" && (
                          <>
                            <Input
                              className={styles.quantityInput}
                              type="number"
                              min="0"
                              step="any"
                              inputMode="decimal"
                              aria-label={`Nytt antal för ${r.orderNumber}`}
                              value={quantities[r.manufacturingOrderId] ?? ""}
                              disabled={pending !== null}
                              onChange={(e) => setQuantities((q) => ({ ...q, [r.manufacturingOrderId]: e.target.value }))}
                            />
                            <span className={styles.note}>st</span>
                          </>
                        )}
                        <Button
                          type="button"
                          variant={r.action === "cancel" ? "danger" : "primary"}
                          size="small"
                          disabled={pending !== null || (r.action === "reduce" && !(Number(quantities[r.manufacturingOrderId]) > 0))}
                          onClick={() => void reduce(r)}
                        >
                          {pending === r.manufacturingOrderId ? "Sparar…" : r.action === "cancel" ? "Makulera" : "Minska"}
                        </Button>
                      </div>
                    )}
                    {outcome && "error" in outcome && <FormError>{outcome.error}</FormError>}
                    {minimum && !(outcome && "done" in outcome) && <span className={styles.note}>{minimum}</span>}
                  </div>
                </li>
              );
            })}
          </ul>
          <p className={styles.note}>Halvfabrikat och inköp under ordern ändras inte — det som blir över går till lager.</p>
        </>
      )}

      {replans.length > 0 && (
        <>
          <h3 className={styles.heading}>Planera om tillverkningen</h3>
          <ul className={styles.list}>
            {replans.map((r) => (
              <li key={r.manufacturingOrderId} className={styles.item}>
                <div className={styles.itemBody}>
                  <span>{replanLine(r)}</span>
                  <div className={styles.quantityRow}>
                    <Button
                      type="button"
                      variant="secondary"
                      size="small"
                      onClick={() => onReplan({ manufacturingOrderId: r.manufacturingOrderId, orderNumber: r.orderNumber, initialDueDate: r.shipDate })}
                    >
                      Planera om strukturen…
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <FormActions>
        <Button type="button" variant="secondary" onClick={onClose} disabled={pending !== null}>
          Stäng
        </Button>
      </FormActions>
    </>
  );
}
