// Resursens operationer (Tillverkning → Resurser → Operationer i beredningen,
// the user 2026-12-09: "lista upp alla operationer som är kopplade till en
// resurs i beredningen"): every routing operation the resource is the
// ordinarie of or an alternativ resurs of (#15, routing_operation_
// alternatives). One row per operation — the service never lets an
// alternative be the operation's ordinarie, and (operation, resource) is
// unique among the alternatives. Read only; the beredning is edited on the
// article card.
import { and, count, eq, ilike, isNotNull, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { articles, routingOperationAlternatives, routingOperations, suppliers, workCenters, type Db } from "@navet/db";
import { ilikePattern, type ListWorkCenterOperationsQuery, type WorkCenterOperationRole } from "@navet/shared";
import { listSortOrder } from "../../system/repository/list-sort.js";

export interface WorkCenterOperationRow {
  // The routing operation's id.
  id: string;
  role: WorkCenterOperationRole;
  // The alternative's rank (1–5); null for the ordinarie.
  rank: number | null;
  articleId: string;
  articleNumber: string;
  articleName: string;
  articleActive: boolean;
  sequenceNo: number;
  description: string | null;
  // The operation's ordinarie — the resource itself on an ordinary row.
  ordinaryWorkCenterCode: string;
  ordinaryWorkCenterName: string;
  // The times this resource runs the operation with, in minutes: an
  // alternative's own, else the ordinarie's (null on the alternative = som
  // ordinarie, read at every use — the same resolution as the TO snapshot).
  setupTime: string;
  runTimePerUnit: string;
  setupFromOrdinary: boolean;
  runFromOrdinary: boolean;
  cycleTimePerUnit: string | null;
  timeUnit: "minutes_per_unit" | "seconds_per_unit" | "units_per_hour";
  costingOnly: boolean;
  // Lego (a legoresurs's operations) — prices are office data; the route is
  // the module's office read.
  subcontractSupplierName: string | null;
  setupPrice: string | null;
  transportPrice: string | null;
  unitPrice: string | null;
}

export async function listWorkCenterOperations(
  db: Db,
  workCenterId: string,
  query: ListWorkCenterOperationsQuery
): Promise<{ rows: WorkCenterOperationRow[]; total: number }> {
  const ordinary = alias(workCenters, "ordinary_work_center");
  const alternative = alias(routingOperationAlternatives, "resource_alternative");
  const roleSql = sql<WorkCenterOperationRole>`(case when ${routingOperations.workCenterId} = ${workCenterId} then 'ordinary' else 'alternative' end)`;
  const setupSql = sql<string>`coalesce(${alternative.setupTime}, ${routingOperations.setupTime})`;
  const runSql = sql<string>`coalesce(${alternative.runTimePerUnit}, ${routingOperations.runTimePerUnit})`;

  const conditions: SQL[] = [or(eq(routingOperations.workCenterId, workCenterId), isNotNull(alternative.id))!];
  if (query.search) {
    const pattern = ilikePattern(query.search);
    conditions.push(or(ilike(articles.articleNumber, pattern), ilike(articles.name, pattern), ilike(routingOperations.description, pattern))!);
  }
  if (query.role === "ordinary") conditions.push(eq(routingOperations.workCenterId, workCenterId));
  if (query.role === "alternative") conditions.push(isNotNull(alternative.id));
  if (query.activeOnly) conditions.push(eq(articles.active, true));
  const where = and(...conditions);
  const alternativeJoin = and(eq(alternative.routingOperationId, routingOperations.id), eq(alternative.workCenterId, workCenterId));

  const [rows, totalRows] = await Promise.all([
    db
      .select({
        id: routingOperations.id,
        role: roleSql,
        rank: alternative.rank,
        articleId: articles.id,
        articleNumber: articles.articleNumber,
        articleName: articles.name,
        articleActive: articles.active,
        sequenceNo: routingOperations.sequenceNo,
        description: routingOperations.description,
        ordinaryWorkCenterCode: ordinary.code,
        ordinaryWorkCenterName: ordinary.name,
        setupTime: setupSql,
        runTimePerUnit: runSql,
        setupFromOrdinary: sql<boolean>`(${alternative.id} is null or ${alternative.setupTime} is null)`,
        runFromOrdinary: sql<boolean>`(${alternative.id} is null or ${alternative.runTimePerUnit} is null)`,
        cycleTimePerUnit: routingOperations.cycleTimePerUnit,
        timeUnit: routingOperations.timeUnit,
        costingOnly: routingOperations.costingOnly,
        subcontractSupplierName: suppliers.name,
        setupPrice: routingOperations.setupPrice,
        transportPrice: routingOperations.transportPrice,
        unitPrice: routingOperations.unitPrice,
      })
      .from(routingOperations)
      .innerJoin(articles, eq(articles.id, routingOperations.articleId))
      .innerJoin(ordinary, eq(ordinary.id, routingOperations.workCenterId))
      .leftJoin(alternative, alternativeJoin)
      .leftJoin(suppliers, eq(suppliers.id, routingOperations.subcontractSupplierId))
      .where(where)
      .orderBy(
        ...listSortOrder(
          query.sort,
          {
            articleNumber: articles.articleNumber,
            articleName: articles.name,
            sequenceNo: routingOperations.sequenceNo,
            description: routingOperations.description,
            role: [roleSql, alternative.rank],
            setupTime: setupSql,
            runTimePerUnit: runSql,
          },
          // The beredning's own order: article, then the operation.
          [sql`${articles.articleNumber} asc`, sql`${routingOperations.sequenceNo} asc`],
          routingOperations.id
        )
      )
      .limit(query.limit)
      .offset(query.offset),
    db
      .select({ total: count() })
      .from(routingOperations)
      .innerJoin(articles, eq(articles.id, routingOperations.articleId))
      .leftJoin(alternative, alternativeJoin)
      .where(where),
  ]);
  return { rows, total: totalRows[0]!.total };
}
