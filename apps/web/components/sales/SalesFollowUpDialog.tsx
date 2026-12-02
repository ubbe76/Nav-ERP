"use client";

import { useState, type ReactNode } from "react";
import { apiFetch, ApiError } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import {
  canCancel,
  canRemove,
  choiceSummary,
  followUpPayload,
  initialChoice,
  orderLine,
  orderNote,
  purchaseLine,
  purchaseNote,
  removedRowIds,
  toggleCancel,
  toggleRemove,
  type ApplySalesFollowUpResult,
  type FollowUpAction,
  type FollowUpChoice,
  type SalesFollowUp,
} from "../../lib/salesFollowUp";
import { useCan } from "../PermissionsProvider";
import { Button } from "../ui/Button";
import { Checkbox } from "../ui/Field";
import { FormActions, FormError, FormNotice } from "../ui/Form";
import { GatedLink } from "../ui/GatedLink";
import { HelpLink } from "../ui/HelpLink";
import { Modal } from "../ui/Modal";
import styles from "./SalesFollowUp.module.css";

// Ta bort raden / Avbryt order when something was made for it (KO → TO →
// inköp etapp 5): the linked TOs (Makulera or Behåll till lager), the
// halvfabrikat under them and the IO rows bought for them. The dialog is the
// confirmation — the API does all of it in one transaction and checks the
// choice again (409 sales-follow-up-changed brings the fresh picture).

export interface SalesFollowUpTarget {
  action: FollowUpAction;
  followUp: SalesFollowUp;
  // The row's article number for the texts (remove_row).
  articleNumber?: string;
  // The revision question's answer, asked before the dialog opened.
  bumpRevision: boolean;
}

export function SalesFollowUpDialog({
  target,
  onClose,
  onDone,
}: {
  target: SalesFollowUpTarget | null;
  onClose: () => void;
  onDone: (result: ApplySalesFollowUpResult) => void;
}) {
  const title = target?.action.action === "cancel_order" ? "Avbryt order" : "Ta bort raden";
  return (
    <Modal open={target !== null} onClose={onClose} title={title}>
      {target && <FollowUpForm key={JSON.stringify(target.followUp.expected)} target={target} onClose={onClose} onDone={onDone} />}
    </Modal>
  );
}

function FollowUpForm({ target, onClose, onDone }: { target: SalesFollowUpTarget; onClose: () => void; onDone: (result: ApplySalesFollowUpResult) => void }) {
  const can = useCan();
  const may = { cancelOrders: can(["tillverkning"]), removePurchaseRows: can(["inkop", "tillverkning"]) };
  const { action } = target;
  const [followUp, setFollowUp] = useState<SalesFollowUp>(target.followUp);
  const [choice, setChoice] = useState<FollowUpChoice>(() => initialChoice(target.followUp, action, may));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const rows = removedRowIds(followUp, action);
  const removing = action.action === "remove_row";

  async function submit() {
    setError(null);
    setPending(true);
    try {
      const result = await apiFetch<ApplySalesFollowUpResult>(`/api/v1/sales-orders/${followUp.salesOrderId}/follow-up`, {
        method: "POST",
        body: JSON.stringify(followUpPayload(followUp, action, choice, target.bumpRevision)),
      });
      onDone(result);
    } catch (err) {
      // The picture changed: show the new one, the choice starts over.
      if (err instanceof ApiError && err.code === "sales-follow-up-changed") {
        const fresh = (err.body as { result?: SalesFollowUp } | undefined)?.result;
        if (fresh) {
          setFollowUp(fresh);
          setChoice(initialChoice(fresh, action, may));
          setNotice(apiErrorMessage(err, "Läget har ändrats"));
          return;
        }
      }
      setError(apiErrorMessage(err, removing ? "Kunde inte ta bort raden" : "Kunde inte avbryta ordern"));
    } finally {
      setPending(false);
    }
  }

  const linked = followUp.orders.filter((o) => o.level === 0);
  const halfOf = (parentId: string) => followUp.orders.filter((o) => o.parentOrderId === parentId);
  const renderOrder = (o: SalesFollowUp["orders"][number]): ReactNode => {
    const enabled = may.cancelOrders && canCancel(o, choice.cancel);
    const note = orderNote(o, action.action);
    const children = halfOf(o.manufacturingOrderId);
    return (
      <li key={o.manufacturingOrderId}>
        <div className={styles.item} style={{ marginLeft: Math.min(o.level, 4) * 16 }} data-disabled={!enabled && !choice.cancel.has(o.manufacturingOrderId)}>
          {o.cancellable && (
            <label className={styles.checkLabel}>
              <Checkbox
                checked={choice.cancel.has(o.manufacturingOrderId)}
                disabled={pending || !enabled}
                onChange={(e) => setChoice(toggleCancel(followUp, action, choice, o.manufacturingOrderId, e.target.checked))}
              />
              Makulera
            </label>
          )}
          <div className={styles.itemBody}>
            <span>
              <GatedLink href={`/tillverkning/ordrar/${o.manufacturingOrderId}`}>{o.orderNumber}</GatedLink>
              {orderLine(o).slice(o.orderNumber.length)}
            </span>
            {o.cancellable && !choice.cancel.has(o.manufacturingOrderId) && o.level === 0 && (
              <span className={styles.note}>behålls — tillverkas till lager</span>
            )}
            {o.cancellable && o.level > 0 && !enabled && !choice.cancel.has(o.manufacturingOrderId) && (
              <span className={styles.note}>{o.exclusive ? "kan makuleras med ordern ovanför" : "görs också till annat behov — står kvar"}</span>
            )}
            {!o.cancellable && note && <span className={styles.note}>{note}</span>}
            {o.cancellable && !may.cancelOrders && <span className={styles.note}>att makulera kräver Tillverkning</span>}
          </div>
        </div>
        {children.length > 0 && <ul className={styles.list} style={{ margin: "var(--space-2) 0 0" }}>{children.map(renderOrder)}</ul>}
      </li>
    );
  };

  return (
    <>
      <div className={styles.intro}>
        <span>
          {removing
            ? `Det finns tillverkning eller inköp som gjordes för raden${target.articleNumber ? ` ${target.articleNumber}` : ""}. Välj vad som ska hända med det — allt görs på en gång när du bekräftar.`
            : "Det finns tillverkning eller inköp som gjordes för ordern. Välj vad som ska hända med det — allt görs på en gång när du bekräftar."}
        </span>
        <HelpLink chapter="forsaljning" anchor="nar-kundordern-andras" label="Hjälp om när kundordern ändras" />
      </div>
      {notice && <FormNotice role="status">{notice}</FormNotice>}
      <FormError margin="below">{error}</FormError>

      {linked.length > 0 && (
        <>
          <h3 className={styles.heading}>Tillverkningsordrar</h3>
          <ul className={styles.list}>{linked.map(renderOrder)}</ul>
        </>
      )}

      {followUp.purchaseRows.length > 0 && (
        <>
          <h3 className={styles.heading}>Inköp</h3>
          <ul className={styles.list}>
            {followUp.purchaseRows.map((r) => {
              const enabled = may.removePurchaseRows && canRemove(r, choice.cancel, rows);
              const note = purchaseNote(r);
              return (
                <li key={r.rowId} className={styles.item} data-disabled={!enabled && !choice.remove.has(r.rowId)}>
                  {r.removable && (
                    <label className={styles.checkLabel}>
                      <Checkbox
                        checked={choice.remove.has(r.rowId)}
                        disabled={pending || !enabled}
                        onChange={(e) => setChoice(toggleRemove(followUp, action, choice, r.rowId, e.target.checked))}
                      />
                      Ta bort
                    </label>
                  )}
                  <div className={styles.itemBody}>
                    <span>
                      <GatedLink href={`/inkop/ordrar/${r.purchaseOrderId}`}>{r.orderNumber}</GatedLink>
                      {purchaseLine(r).slice(r.orderNumber.length)}
                    </span>
                    {note && <span className={styles.note}>{note}</span>}
                    {r.removable && !enabled && !choice.remove.has(r.rowId) && may.removePurchaseRows && (
                      <span className={styles.note}>behövs så länge tillverkningsordern den köps till står kvar</span>
                    )}
                    {r.removable && !may.removePurchaseRows && <span className={styles.note}>att ta bort kräver Inköp eller Tillverkning</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <p className={styles.summary}>{choiceSummary(followUp, action, choice)}</p>
      <FormActions>
        <Button type="button" variant="secondary" onClick={onClose} disabled={pending}>
          {removing ? "Avbryt" : "Stäng"}
        </Button>
        <Button type="button" variant="danger" onClick={() => void submit()} disabled={pending}>
          {pending ? "Sparar…" : removing ? "Ta bort raden" : "Avbryt order"}
        </Button>
      </FormActions>
    </>
  );
}
