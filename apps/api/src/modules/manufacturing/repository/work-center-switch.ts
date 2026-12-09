// Byt resurs i beredningen (Resursens operationer, the user 2026-12-09): the
// chosen routing operations move from one resource to another in EN
// transaction. The rules are the pure service/work-center-switch.ts, run on
// the rows as locked here.
//
// Lock order — the same as the beredning's own edit (repo.
// updateRoutingOperation): the routing operations FOR NO KEY UPDATE (sorted
// on id, so two switches over the same operations never wait on each other
// crosswise; not FOR UPDATE, which a TO being created — the FK's FOR KEY
// SHARE on routing_operation_id — would wait for), then the two resources
// FOR SHARE, sorted, last. A type change of the target to lego
// (updateWorkCenter, FOR NO KEY UPDATE) and the switch wait for each other.
import { and, asc, eq, inArray } from "drizzle-orm";
import { articles, manufacturingOrders, moOperations, routingOperationAlternatives, routingOperations, workCenters, type Db } from "@navet/db";
import { openOrderOperationsOn } from "./work-center-operations.js";
import {
  operationSwitchRole,
  supplierFollowsSwitch,
  workCenterSwitchProblem,
  type SwitchResource,
  type SwitchRole,
} from "../service/work-center-switch.js";

export interface WorkCenterSwitchProblem {
  operationId: string;
  // null: the operation no longer exists.
  articleNumber: string | null;
  sequenceNo: number | null;
  reason: string;
}

export interface WorkCenterSwitchedOperation {
  operationId: string;
  articleNumber: string;
  sequenceNo: number;
  role: SwitchRole;
}

export type WorkCenterSwitchOutcome =
  | { kind: "from-not-found" }
  | { kind: "to-not-found" }
  | { kind: "invalid"; message: string }
  | { kind: "blocked"; problems: WorkCenterSwitchProblem[] }
  | {
      kind: "switched";
      from: SwitchResource;
      to: SwitchResource;
      switched: WorkCenterSwitchedOperation[];
      skipped: WorkCenterSwitchProblem[];
    };

export async function switchWorkCenterOperations(
  db: Db,
  input: { fromWorkCenterId: string; toWorkCenterId: string; operationIds: string[]; skipBlocked: boolean }
): Promise<WorkCenterSwitchOutcome> {
  return db.transaction(async (tx) => {
    const operations = await tx
      .select({
        id: routingOperations.id,
        workCenterId: routingOperations.workCenterId,
        subcontractSupplierId: routingOperations.subcontractSupplierId,
        sequenceNo: routingOperations.sequenceNo,
        articleNumber: articles.articleNumber,
      })
      .from(routingOperations)
      .innerJoin(articles, eq(articles.id, routingOperations.articleId))
      .where(inArray(routingOperations.id, input.operationIds))
      .orderBy(asc(routingOperations.id))
      .for("no key update", { of: routingOperations });
    const alternatives = operations.length
      ? await tx
          .select({ routingOperationId: routingOperationAlternatives.routingOperationId, workCenterId: routingOperationAlternatives.workCenterId })
          .from(routingOperationAlternatives)
          .where(inArray(routingOperationAlternatives.routingOperationId, operations.map((o) => o.id)))
      : [];

    const resources = await tx
      .select({ id: workCenters.id, code: workCenters.code, type: workCenters.type, active: workCenters.active, supplierId: workCenters.supplierId })
      .from(workCenters)
      .where(inArray(workCenters.id, [input.fromWorkCenterId, input.toWorkCenterId]))
      .orderBy(asc(workCenters.id))
      .for("share");
    const from = resources.find((r) => r.id === input.fromWorkCenterId);
    if (!from) return { kind: "from-not-found" };
    const to = resources.find((r) => r.id === input.toWorkCenterId);
    if (!to) return { kind: "to-not-found" };
    const invalid = workCenterSwitchProblem(from, to);
    if (invalid) return { kind: "invalid", message: invalid };

    const alternativesOf = new Map<string, string[]>();
    for (const a of alternatives) alternativesOf.set(a.routingOperationId, [...(alternativesOf.get(a.routingOperationId) ?? []), a.workCenterId]);
    const found = new Map(operations.map((o) => [o.id, o]));

    // In the order the caller sent them, so the reasons read like its list.
    const problems: WorkCenterSwitchProblem[] = [];
    const switched: (WorkCenterSwitchedOperation & { supplierFollows: boolean })[] = [];
    for (const id of input.operationIds) {
      const operation = found.get(id);
      if (!operation) {
        problems.push({ operationId: id, articleNumber: null, sequenceNo: null, reason: "Operationen finns inte längre" });
        continue;
      }
      const decided = operationSwitchRole(
        { workCenterId: operation.workCenterId, alternativeWorkCenterIds: alternativesOf.get(id) ?? [] },
        from,
        to
      );
      if ("problem" in decided) {
        problems.push({ operationId: id, articleNumber: operation.articleNumber, sequenceNo: operation.sequenceNo, reason: decided.problem });
        continue;
      }
      switched.push({
        operationId: id,
        articleNumber: operation.articleNumber,
        sequenceNo: operation.sequenceNo,
        role: decided.role,
        supplierFollows: decided.role === "ordinary" && supplierFollowsSwitch(operation.subcontractSupplierId, from, to),
      });
    }
    if (problems.length > 0 && !input.skipBlocked) return { kind: "blocked", problems };

    const ordinary = switched.filter((o) => o.role === "ordinary");
    const following = ordinary.filter((o) => o.supplierFollows).map((o) => o.operationId);
    const keeping = ordinary.filter((o) => !o.supplierFollows).map((o) => o.operationId);
    const alternative = switched.filter((o) => o.role === "alternative").map((o) => o.operationId);
    // Each UPDATE is conditioned on `from` still being where the rules found
    // it — the rows are locked, so it is, but a mistake here must move
    // nothing rather than something else.
    if (following.length > 0) {
      await tx
        .update(routingOperations)
        .set({ workCenterId: to.id, subcontractSupplierId: to.supplierId })
        .where(and(inArray(routingOperations.id, following), eq(routingOperations.workCenterId, from.id)));
    }
    if (keeping.length > 0) {
      await tx
        .update(routingOperations)
        .set({ workCenterId: to.id })
        .where(and(inArray(routingOperations.id, keeping), eq(routingOperations.workCenterId, from.id)));
    }
    if (alternative.length > 0) {
      await tx
        .update(routingOperationAlternatives)
        .set({ workCenterId: to.id })
        .where(and(inArray(routingOperationAlternatives.routingOperationId, alternative), eq(routingOperationAlternatives.workCenterId, from.id)));
    }

    return {
      kind: "switched",
      from,
      to,
      switched: switched.map(({ supplierFollows: _supplierFollows, ...o }) => o),
      skipped: problems,
    };
  });
}

// "Byt också på öppna tillverkningsordrar": the switched routing
// operations' work still waiting on the resource (openOrderOperationsOn —
// the list's Öppna TO), in order number and operation order. Read after
// the beredning's commit; each one is then switched in its own transaction,
// which checks again that it is still on the resource.
export interface OpenOrderOperation {
  manufacturingOrderId: string;
  moOperationId: string;
  orderNumber: string;
  sequenceNo: number;
}

export async function listOpenOrderOperations(db: Db, routingOperationIds: string[], workCenterId: string): Promise<OpenOrderOperation[]> {
  if (routingOperationIds.length === 0) return [];
  return db
    .select({
      manufacturingOrderId: moOperations.manufacturingOrderId,
      moOperationId: moOperations.id,
      orderNumber: manufacturingOrders.orderNumber,
      sequenceNo: moOperations.sequenceNo,
    })
    .from(moOperations)
    .innerJoin(manufacturingOrders, eq(manufacturingOrders.id, moOperations.manufacturingOrderId))
    .where(and(inArray(moOperations.routingOperationId, routingOperationIds), openOrderOperationsOn(workCenterId)))
    .orderBy(asc(manufacturingOrders.orderNumber), asc(moOperations.sequenceNo), asc(moOperations.id));
}
