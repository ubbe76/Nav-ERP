"use client";

import { useState, type FormEvent } from "react";
import { Button } from "../ui/Button";
import { Field, Select, Toggle } from "../ui/Field";
import { Form, FormActions, FormError, FormHint } from "../ui/Form";
import { ApiError, apiFetch } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import type { WorkCenter, WorkCenterSwitchProblem, WorkCenterSwitchResult } from "../../lib/types";
import styles from "./WorkCenterOperationsPageClient.module.css";

// Byt resurs i beredningen (Resursens operationer, the user 2026-12-09): the
// chosen operations move from the page's resource to another — the
// ordinarie where it is the ordinarie, the alternative where it is an
// alternative (POST /work-centers/:id/routing-operations/switch). The server
// decides everything: a 409 names each operation that cannot move and
// nothing is written; **Byt de övriga** sends the same choice with
// skipBlocked. Own resources are switched for own, lego for lego — the
// list offers only those (the server refuses the rest anyway). **Byt också
// på öppna tillverkningsordrar** (Tillverkning only, and only when the
// chosen operations have work waiting on the resource on open TOs — the
// list's Öppna TO) sends includeOpenOrders: the server then switches each
// such TO operation through the TO card's own path.

function operationLabel(problem: WorkCenterSwitchProblem): string {
  return problem.articleNumber !== null ? `${problem.articleNumber} op ${problem.sequenceNo}` : "Okänd operation";
}

export function SwitchWorkCenterDialog({
  from,
  workCenters,
  operationIds,
  openOrderOperations,
  canEditOrders,
  onCancel,
  onDone,
}: {
  from: WorkCenter;
  workCenters: WorkCenter[];
  operationIds: string[];
  // Σ Öppna TO over the chosen operations.
  openOrderOperations: number;
  canEditOrders: boolean;
  onCancel: () => void;
  onDone: (result: WorkCenterSwitchResult, to: WorkCenter) => void;
}) {
  const lego = from.type === "subcontract";
  const choices = workCenters
    .filter((wc) => wc.active && wc.id !== from.id && (wc.type === "subcontract") === lego)
    .sort((a, b) => a.code.localeCompare(b.code, "sv", { numeric: true }));
  const [toId, setToId] = useState("");
  const offerOrders = canEditOrders && openOrderOperations > 0;
  const [includeOpenOrders, setIncludeOpenOrders] = useState(false);
  const [problems, setProblems] = useState<WorkCenterSwitchProblem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const count = operationIds.length;
  const movable = count - problems.length;

  function choose(id: string) {
    setToId(id);
    // The reasons are the target's: a new choice is a new question.
    setProblems([]);
    setError(null);
  }

  async function submit(skipBlocked: boolean) {
    const to = choices.find((wc) => wc.id === toId);
    if (!to) return;
    setError(null);
    setSaving(true);
    try {
      const result = await apiFetch<WorkCenterSwitchResult>(`/api/v1/work-centers/${from.id}/routing-operations/switch`, {
        method: "POST",
        body: JSON.stringify({ toWorkCenterId: to.id, operationIds, skipBlocked, includeOpenOrders: offerOrders && includeOpenOrders }),
      });
      onDone(result, to);
    } catch (err) {
      const blocked = err instanceof ApiError ? (err.body as { problems?: WorkCenterSwitchProblem[] } | undefined)?.problems : undefined;
      if (blocked) setProblems(blocked);
      else setError(apiErrorMessage(err, "Resursen kunde inte bytas"));
    } finally {
      setSaving(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void submit(problems.length > 0);
  }

  return (
    <Form onSubmit={onSubmit}>
      <Field label="Ny resurs" htmlFor="switchWorkCenterTo">
        <Select id="switchWorkCenterTo" value={toId} onChange={(e) => choose(e.target.value)} disabled={saving || choices.length === 0}>
          <option value="">Välj resurs…</option>
          {choices.map((wc) => (
            <option key={wc.id} value={wc.id}>
              {wc.code} {wc.name}
            </option>
          ))}
        </Select>
      </Field>
      <FormHint attached>
        {count === 1 ? "1 operation" : `${count} operationer`} flyttas från {from.code} {from.name}.{" "}
        {choices.length === 0
          ? lego
            ? "Det finns ingen annan aktiv legoresurs att byta till."
            : "Det finns ingen annan aktiv maskin eller personal att byta till."
          : lego
            ? "Bara aktiva legoresurser kan väljas."
            : "Bara aktiva maskiner och personal kan väljas — en legoresurs byts på artikelkortet."}
      </FormHint>

      {lego ? (
        <FormHint>
          Har operationen samma leverantör som {from.code} {from.name} får den den nya legoresursens leverantör — en leverantör som valts för
          just operationen står kvar. Ställpris, transportkostnad och styckpris står kvar, så se över dem efter bytet.
        </FormHint>
      ) : (
        <FormHint>
          Där {from.code} är ordinarie får operationen den nya resursen, där den är alternativ tar den nya resursen dess plats. Tiderna står
          kvar.
        </FormHint>
      )}
      {offerOrders ? (
        <>
          <Field label="Byt också på öppna tillverkningsordrar" htmlFor="switchWorkCenterOrders">
            <Toggle
              id="switchWorkCenterOrders"
              checked={includeOpenOrders}
              disabled={saving}
              onChange={(e) => setIncludeOpenOrders(e.target.checked)}
            />
          </Field>
          <FormHint attached>
            {openOrderOperations === 1
              ? `1 operation på en frisläppt eller pågående tillverkningsorder ligger på ${from.code} och är inte klar.`
              : `${openOrderOperations} operationer på frisläppta eller pågående tillverkningsordrar ligger på ${from.code} och är inte klara.`}{" "}
            När den är på flyttas de också och ordrarna planeras om, precis som när resursen byts på TO-kortet. En operation
            som någon är instämplad på, eller en legooperation med inköpsorder, byts inte.
          </FormHint>
        </>
      ) : (
        <FormHint>
          {openOrderOperations > 0
            ? `${openOrderOperations === 1 ? "1 operation" : `${openOrderOperations} operationer`} på öppna tillverkningsordrar ligger kvar på ${from.code} — att byta dem kräver behörigheten Tillverkning.`
            : `Inga frisläppta eller pågående tillverkningsordrar har de här operationerna kvar att göra på ${from.code}.`}
        </FormHint>
      )}

      <FormError>{error}</FormError>
      {problems.length > 0 && (
        <>
          <FormError>
            {problems.length === 1 ? "En operation kan inte byta resurs:" : `${problems.length} operationer kan inte byta resurs:`}
          </FormError>
          <ul className={styles.problems}>
            {problems.map((p) => (
              <li key={p.operationId}>
                <strong>{operationLabel(p)}</strong> — {p.reason}
              </li>
            ))}
          </ul>
          {movable > 0 && (
            <FormHint>Byt de övriga flyttar {movable === 1 ? "den andra operationen" : `de andra ${movable} operationerna`}.</FormHint>
          )}
        </>
      )}

      <FormActions>
        <Button type="button" variant="secondary" onClick={onCancel} disabled={saving}>
          Avbryt
        </Button>
        {problems.length === 0 ? (
          <Button type="submit" variant="primary" disabled={saving || toId === ""}>
            {saving ? "Byter…" : "Byt resurs"}
          </Button>
        ) : (
          movable > 0 && (
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? "Byter…" : `Byt de övriga (${movable})`}
            </Button>
          )
        )}
      </FormActions>
    </Form>
  );
}
