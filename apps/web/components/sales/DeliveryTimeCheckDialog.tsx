"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/Button";
import { Checkbox } from "../ui/Field";
import { FormActions, FormError, FormHint, FormNotice } from "../ui/Form";
import { GatedLink } from "../ui/GatedLink";
import { Modal } from "../ui/Modal";
import { DeliveryTimeCheckResult } from "./DeliveryTimeCheckResult";
import {
  appliedDateText,
  applyDeliveryTime,
  chosenDtcDate,
  chosenPromise,
  defaultLockPlans,
  runDeliveryTimeCheck,
  UNLOCKED_HINT,
  type DeliveryTimeCheckRequest,
} from "../../lib/deliveryTimeCheck";
import { ApiError } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import type { ApplyDeliveryTimeResult, DeliveryTimeCheckResult as Result } from "../../lib/types";
import { shortDate } from "../../lib/planning";
import styles from "./DeliveryTimeCheckDialog.module.css";

// Runs Leveranstidskontroll when it opens and shows the result. "Använd
// datumet" (only when the check found a delivery date) hands the date back to
// the caller, which decides where it goes (order header or the new-order form).
//
// From a saved order card (request.salesOrderId) a result with shortage
// batches also offers "Skapa tillverkningsordrar för det som saknas": the
// reservation endpoint creates the manufacturing orders on the days the
// check counted and, in the same transaction, sets the order's expected
// delivery date — onUseDate is not called. Ordrarna mot datumet (etapp 2):
// when the order has a date, "Sätt orderns leveransdatum till …" is a
// choice (ticked when the date does not hold); kept, the TOs are dated
// against the order's date. "Lås dagarna" follows B2 (defaultLockPlans).
export function DeliveryTimeCheckDialog({
  open,
  onClose,
  request,
  withCustomer,
  onUseDate,
  useDateBusy = false,
  useDateError = null,
  onApplied,
  canCreateOrders = false,
  rowsWithOwnDate = 0,
}: {
  open: boolean;
  onClose: () => void;
  // Read when the dialog opens.
  request: DeliveryTimeCheckRequest;
  withCustomer: boolean;
  onUseDate: (date: string) => void;
  useDateBusy?: boolean;
  useDateError?: string | null;
  // The reservation went through (the order card reloads its rows).
  onApplied?: () => void;
  // Only a confirmed order (or one in production) can get linked TOs — the
  // API refuses a quote (sales-order-not-open), so the box is not offered.
  canCreateOrders?: boolean;
  // Order rows that carry their own leveransdatum — "Använd datumet" sets the
  // order's date only, those rows keep theirs.
  rowsWithOwnDate?: number;
}) {
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [reserve, setReserve] = useState(true);
  // Which date is used when the alternatives gave an earlier one.
  const [withAlternatives, setWithAlternatives] = useState(true);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [changedNotice, setChangedNotice] = useState<string | null>(null);
  const [applied, setApplied] = useState<ApplyDeliveryTimeResult | null>(null);
  // Ordrarna mot datumet: the user's own choices win over the defaults
  // (null = not touched — the default follows the shown result).
  const [setDateChoice, setSetDateChoice] = useState<boolean | null>(null);
  const [lockChoice, setLockChoice] = useState<boolean | null>(null);
  const requestRef = useRef(request);
  requestRef.current = request;

  useEffect(() => {
    if (!open) return;
    let active = true;
    setResult(null);
    setError(null);
    setLoading(true);
    setReserve(true);
    setWithAlternatives(true);
    setApplyError(null);
    setChangedNotice(null);
    setApplied(null);
    setSetDateChoice(null);
    setLockChoice(null);
    runDeliveryTimeCheck(requestRef.current)
      .then((r) => {
        if (active) setResult(r);
      })
      .catch((err) => {
        if (active) setError(apiErrorMessage(err, "Kunde inte kontrollera leveranstiden"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  const salesOrderId = request.salesOrderId;
  const batchCount = result?.batches?.length ?? 0;
  const canReserve = canCreateOrders && withCustomer && !!salesOrderId && batchCount > 0;

  const usesAlt = result?.usesAlternatives === true;
  const effectiveAlt = usesAlt && withAlternatives && chosenDtcDate(result!, true) !== null;
  // The shown batches are the alternative run's; with ordinary resources the
  // count can differ, so the count guard is only sent for the shown run.
  async function applyReservation(
    orderId: string,
    deliveryDate: string,
    expectedOrders: number | undefined,
    dates: { setDeliveryDate: boolean; lockPlans: boolean }
  ) {
    setApplyError(null);
    setChangedNotice(null);
    setApplying(true);
    try {
      const res = await applyDeliveryTime({
        salesOrderId: orderId,
        deliveryDate,
        expectedOrders,
        ...(usesAlt ? { useAlternatives: effectiveAlt } : {}),
        setDeliveryDate: dates.setDeliveryDate,
        lockPlans: dates.lockPlans,
      });
      setApplied(res);
      onApplied?.();
    } catch (err) {
      const newResult = err instanceof ApiError && err.code === "delivery-time-changed" ? changedResult(err) : null;
      if (newResult) {
        // Someone booked capacity in between: show the new check and let the
        // user decide again.
        setResult(newResult);
        setWithAlternatives(true);
        setSetDateChoice(null);
        setLockChoice(null);
        setChangedNotice(
          newResult.deliveryDate
            ? `Läget har ändrats sedan kontrollen — det nya datumet är ${newResult.deliveryDate}${newResult.usesAlternatives ? " med alternativa resurser" : ""}`
            : "Läget har ändrats sedan kontrollen — kontrollen hittar inget datum längre"
        );
      } else {
        setApplyError(apiErrorMessage(err, "Kunde inte skapa tillverkningsordrarna"));
      }
    } finally {
      setApplying(false);
    }
  }

  const chosenDate = result ? chosenDtcDate(result, withAlternatives) : null;
  // The verdict on the order's dates for the chosen resources (null = the
  // order has no date: the reservation sets the checked one, as before).
  const promise = result ? chosenPromise(result, withAlternatives) : null;
  const reserving = canReserve && reserve && !applied;
  // Offered only when there is a date to keep that is not already the checked one.
  const offerSetDate = reserving && promise !== null && chosenDate !== null && promise.date !== chosenDate;
  const setDate = promise === null || chosenDate === null || promise.date === chosenDate ? true : (setDateChoice ?? !promise.holds);
  const lockPlans = lockChoice ?? defaultLockPlans(promise, setDate);
  const noOrdersWarning =
    usesAlt && effectiveAlt && !(canReserve && reserve)
      ? "Datumet bygger på alternativ resurs. Tillverkningsordrar som skapas senare planeras på ordinarie resurs — skapa dem här för att hålla datumet."
      : null;

  function useDate(date: string) {
    if (canReserve && reserve && salesOrderId) {
      void applyReservation(salesOrderId, date, usesAlt && !effectiveAlt ? undefined : batchCount, { setDeliveryDate: setDate, lockPlans });
      return;
    }
    onUseDate(date);
  }

  const busy = useDateBusy || applying;

  return (
    <Modal open={open} onClose={onClose} title="Leveranstidskontroll" wide>
      <FormError>{error}</FormError>
      {changedNotice && <FormNotice>{changedNotice}</FormNotice>}
      {loading && <FormHint>Kontrollerar…</FormHint>}
      {result && (
        <DeliveryTimeCheckResult
          result={result}
          withCustomer={withCustomer}
          withAlternatives={withAlternatives}
          onAlternativeModeChange={applied ? undefined : setWithAlternatives}
        />
      )}
      {result && !withCustomer && <FormHint>Välj kund för att räkna med kundens transportdagar.</FormHint>}

      {canReserve && !applied && (
        <label className={styles.reserve}>
          <Checkbox checked={reserve} disabled={busy} onChange={(e) => setReserve(e.target.checked)} />
          <span>Skapa tillverkningsordrar för det som saknas ({batchCount} st)</span>
        </label>
      )}
      {reserving && offerSetDate && (
        <label className={styles.reserve}>
          <Checkbox checked={setDate} disabled={busy} onChange={(e) => setSetDateChoice(e.target.checked)} />
          <span>Sätt orderns leveransdatum till {shortDate(chosenDate!)}</span>
        </label>
      )}
      {reserving && (
        <label className={styles.reserve}>
          <Checkbox checked={lockPlans} disabled={busy} onChange={(e) => setLockChoice(e.target.checked)} />
          <span>Lås dagarna så att leveransdatumet håller</span>
        </label>
      )}
      {reserving && !lockPlans && !setDate && <FormHint attached>{UNLOCKED_HINT}</FormHint>}
      {/* KO → TO → inköp: the card's own action also buys (one transaction). */}
      {canReserve && !applied && (
        <FormHint attached>Inköp och lego för ordern skapas med Skapa det som saknas… på kundordern.</FormHint>
      )}

      {withCustomer && !applied && noOrdersWarning && <FormNotice>{noOrdersWarning}</FormNotice>}

      {applied && (
        <>
          <p className={styles.appliedTitle}>
            {appliedDateText(applied)}{" "}
            {applied.manufacturingOrders.length > 0
              ? applied.manufacturingOrders.length === 1
                ? "1 tillverkningsorder skapad:"
                : `${applied.manufacturingOrders.length} tillverkningsordrar skapade:`
              : "Inga tillverkningsordrar behövde skapas."}
          </p>
          {applied.manufacturingOrders.length > 0 && (
            <ul className={styles.created}>
              {applied.manufacturingOrders.map((mo) => (
                <li key={mo.id} className={styles.createdRow}>
                  <GatedLink href={`/tillverkning/ordrar/${mo.id}`} className={styles.createdLink}>
                    {mo.orderNumber}
                  </GatedLink>{" "}
                  <span className={styles.createdMeta}>
                    {mo.articleNumber} · {mo.quantity} st{mo.level > 1 ? " · halvfabrikat" : ""}
                  </span>
                  {(mo.resourceSwitches ?? []).map((sw) => (
                    <div key={sw.sequenceNo} className={styles.createdMeta}>
                      {mo.orderNumber}: op {sw.sequenceNo} bytt från {sw.fromCode} till {sw.toCode} (Vald för hand)
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          )}
          {applied.warnings.map((w, i) => (
            <FormNotice key={i}>{typeof w === "string" ? w : w.message}</FormNotice>
          ))}
        </>
      )}

      {withCustomer && chosenDate && !applied && rowsWithOwnDate > 0 && (!reserving || setDate) && (
        <FormHint>
          {rowsWithOwnDate === 1
            ? "1 rad har ett eget leveransdatum och behåller det."
            : `${rowsWithOwnDate} rader har ett eget leveransdatum och behåller det.`}
        </FormHint>
      )}

      <FormError margin="above">{useDateError}</FormError>
      <FormError margin="above">{applyError}</FormError>
      <FormActions>
        {withCustomer && chosenDate && !applied && (
          <Button type="button" variant="primary" disabled={busy} onClick={() => useDate(chosenDate)}>
            {busy
              ? "Sparar…"
              : reserving && !setDate
                ? "Skapa tillverkningsordrar"
                : result?.promise
                  ? `Använd ${shortDate(chosenDate)}`
                  : "Använd datumet"}
          </Button>
        )}
        <Button type="button" variant="secondary" onClick={onClose}>
          Stäng
        </Button>
      </FormActions>
    </Modal>
  );
}

// The 409 delivery-time-changed body carries the fresh check as `result`.
function changedResult(err: ApiError): Result | null {
  const body = err.body as { result?: Result } | undefined;
  return body?.result ?? null;
}
