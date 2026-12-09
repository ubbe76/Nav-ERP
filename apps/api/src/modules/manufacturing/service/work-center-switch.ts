// Byt resurs i beredningen (Resursens operationer, the user 2026-12-09) —
// the rules for moving routing operations from one resource to another.
// Pure (no DB imports): the repository leaf work-center-switch.ts runs them
// on the rows it has locked. Swedish texts, shown as they are.
//
// The page's resource (`from`) sits on each chosen operation either as its
// ordinarie or as one of its alternativa resurser (#15, never both). The
// switch puts `to` in that same place and nothing else changes: the times,
// the alternative's rank and own times, the drawings and the material links
// stay. A TO already created keeps its own snapshot (Byt resurs on the TO
// card is the TO's own).

export interface SwitchResource {
  id: string;
  code: string;
  type: string;
  active: boolean;
  supplierId: string | null;
}

export type SwitchRole = "ordinary" | "alternative";

// 400 work-center-switch-invalid: the target as such. An own resource
// (maskin, personal) is switched for an own one and a legoresurs for a
// legoresurs — lego carries supplier and prices and is reported through the
// receipt, an own operation carries times and alternatives, so a change of
// kind is a change of the operation and belongs on the article card. An
// inactive resource is never put on an operation (the alternatives' rule
// for a new one, routing-alternatives.ts).
export function workCenterSwitchProblem(from: SwitchResource, to: SwitchResource): string | null {
  if (to.id === from.id) return `Välj en annan resurs än ${from.code}`;
  if (!to.active) return `Resurs ${to.code} är inaktiv`;
  const fromLego = from.type === "subcontract";
  const toLego = to.type === "subcontract";
  if (fromLego && !toLego) return `Resurs ${to.code} är ingen legoresurs — en legoresurs byts mot en annan legoresurs`;
  if (!fromLego && toLego) return `Resurs ${to.code} är en legoresurs — en maskin eller personal byts mot en annan maskin eller personal`;
  return null;
}

// One operation as locked: its ordinarie and its alternatives' resources.
// Returns where `from` sits on it, or why it cannot move. An operation
// where `to` already sits is left to the article card, where the editor
// swaps ordinarie and alternative with their times (OperationModal) — the
// switch never decides whose times win.
export function operationSwitchRole(
  operation: { workCenterId: string; alternativeWorkCenterIds: readonly string[] },
  from: Pick<SwitchResource, "id" | "code">,
  to: Pick<SwitchResource, "id" | "code">
): { role: SwitchRole } | { problem: string } {
  const toIsAlternative = operation.alternativeWorkCenterIds.includes(to.id);
  if (operation.workCenterId === from.id) {
    if (toIsAlternative) return { problem: `Resurs ${to.code} är redan alternativ på operationen — byt på artikelkortet` };
    return { role: "ordinary" };
  }
  if (operation.alternativeWorkCenterIds.includes(from.id)) {
    if (operation.workCenterId === to.id) return { problem: `Resurs ${to.code} är redan operationens ordinarie resurs — ta bort ${from.code} ur alternativen på artikelkortet` };
    if (toIsAlternative) return { problem: `Resurs ${to.code} är redan alternativ på operationen — ta bort ${from.code} ur alternativen på artikelkortet` };
    return { role: "alternative" };
  }
  return { problem: `Operationen använder inte längre resurs ${from.code}` };
}

// A lego operation's supplier follows the new legoresurs when it was the old
// resource's own (or none) — the value a new operation gets from its
// resource (createRoutingOperation, the operation import). A supplier chosen
// for the operation itself stays, and so does every one when the new
// resource has none. The prices are never touched: they are the operation's.
export function supplierFollowsSwitch(operationSupplierId: string | null, from: SwitchResource, to: SwitchResource): boolean {
  if (to.type !== "subcontract" || to.supplierId === null) return false;
  return operationSupplierId === null || operationSupplierId === from.supplierId;
}
