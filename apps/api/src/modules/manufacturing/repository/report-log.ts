// Rapporteringslogg (Tillverkning → Rapporteringslogg, the user 2026-12-09):
// the TO card's Rapporteringar across every order — what was reported, on
// which order, operation and resource, by whom and when — read straight from
// the report log (mo_reports + mo_report_materials, migration 0117). Read
// only: Ångra stays on the TO card, which knows its order's rules.
import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  articles,
  employees,
  manufacturingOrders,
  moMaterialConsumptions,
  moOperations,
  moReportMaterials,
  moReports,
  purchaseOrders,
  stockBatches,
  stockLocations,
  timeReports,
  units,
  users,
  workCenters,
  type Db,
} from "@navet/db";
import { ilikePattern, type ListManufacturingReportsQuery, type MoReportType } from "@navet/shared";
import { listSortOrder } from "../../system/repository/list-sort.js";

// The report's type — ONE rule, in the order the TO card labels a report
// (ReportsSection's reportLabel): a row from before the log first, then
// Slutför order and Materialuttag (their kind), then the operation reports
// by source. What the list filters and sorts on and what the web labels.
export const moReportTypeSql = sql<MoReportType>`(case
  when ${moReports.source} = 'migration' then 'migration'
  when ${moReports.kind} = 'completion' then 'completion'
  when ${moReports.kind} = 'material' then 'material'
  when ${moReports.source} = 'auto_close' then 'auto_close'
  when ${moReports.source} = 'stamp_correction' then 'stamp_correction'
  when ${moReports.source} = 'manual_report' then 'manual_report'
  when ${moReports.source} = 'terminal' then 'stamp'
  when ${moReports.source} = 'purchase_receipt' then 'purchase_receipt'
  else 'operation' end)`;

// The resource the report was made on: a stamp's time report keeps its own
// resource (0192 — the operation may have switched since), else the
// operation's. Slutför order and a manual draw have neither.
const reportWorkCenterId = sql`coalesce(${timeReports.workCenterId}, ${moOperations.workCenterId})`;
// Who did it: the employee (terminal, Rapportera, Stämplingar), else the
// user at the TO card — the card's Av column.
const reportEmployeeId = sql`coalesce(${moReports.employeeId}, ${timeReports.employeeId})`;

export interface ReportLogMaterial {
  articleNumber: string;
  quantity: string;
  unitCode: string | null;
  // null = a service component (never stocked).
  locationName: string | null;
  batchNumber: string | null;
  batchKind: "batch" | "serial" | null;
}

export interface ReportLogRow {
  id: string;
  type: MoReportType;
  kind: "operation" | "completion" | "material";
  source: string;
  manufacturingOrderId: string;
  orderNumber: string;
  articleId: string;
  articleNumber: string;
  articleName: string;
  unitCode: string | null;
  moOperationId: string | null;
  sequenceNo: number | null;
  operationDescription: string | null;
  workCenterId: string | null;
  workCenterCode: string | null;
  workCenterName: string | null;
  quantityOk: string;
  quantityScrapped: string;
  quantityReceived: string;
  receiptLocationName: string | null;
  receiptBatchNumber: string | null;
  hours: string | null;
  employeeName: string | null;
  userName: string | null;
  purchaseOrderId: string | null;
  purchaseOrderNumber: string | null;
  createdAt: Date;
  undoneAt: Date | null;
  undoneByName: string | null;
  materials: ReportLogMaterial[];
}

export async function listReportLog(db: Db, query: ListManufacturingReportsQuery): Promise<{ rows: ReportLogRow[]; total: number }> {
  const reportWorkCenter = alias(workCenters, "report_work_center");
  const reportEmployee = alias(employees, "report_employee");
  const undoneByUser = alias(users, "undone_by_user");
  const receiptLocation = alias(stockLocations, "receipt_location");

  const conditions: SQL[] = [];
  if (query.search) {
    const pattern = ilikePattern(query.search);
    conditions.push(
      or(
        ilike(manufacturingOrders.orderNumber, pattern),
        ilike(articles.articleNumber, pattern),
        ilike(articles.name, pattern),
        ilike(reportEmployee.name, pattern),
        ilike(users.name, pattern),
        ilike(purchaseOrders.orderNumber, pattern)
      )!
    );
  }
  // Stockholm days, the whole `to` day (the audit log's rule).
  if (query.from) conditions.push(gte(moReports.createdAt, sql`(${query.from}::date)::timestamp at time zone 'Europe/Stockholm'`));
  if (query.to) conditions.push(lt(moReports.createdAt, sql`((${query.to}::date + 1)::timestamp at time zone 'Europe/Stockholm')`));
  if (query.type && query.type.length > 0) conditions.push(inArray(moReportTypeSql, query.type));
  if (query.workCenterId) conditions.push(sql`${reportWorkCenterId} = ${query.workCenterId}`);
  if (query.employeeId) conditions.push(sql`${reportEmployeeId} = ${query.employeeId}`);
  if (query.manufacturingOrderId) conditions.push(eq(moReports.manufacturingOrderId, query.manufacturingOrderId));
  if (query.articleId) conditions.push(eq(manufacturingOrders.articleId, query.articleId));
  if (query.hideUndone) conditions.push(isNull(moReports.undoneAt));
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const rowsQuery = db
    .select({
      id: moReports.id,
      type: moReportTypeSql,
      kind: moReports.kind,
      source: moReports.source,
      manufacturingOrderId: moReports.manufacturingOrderId,
      orderNumber: manufacturingOrders.orderNumber,
      articleId: manufacturingOrders.articleId,
      articleNumber: articles.articleNumber,
      articleName: articles.name,
      unitCode: units.code,
      moOperationId: moReports.moOperationId,
      sequenceNo: moOperations.sequenceNo,
      operationDescription: moOperations.description,
      workCenterId: reportWorkCenter.id,
      workCenterCode: reportWorkCenter.code,
      workCenterName: reportWorkCenter.name,
      quantityOk: moReports.quantityOk,
      quantityScrapped: moReports.quantityScrapped,
      quantityReceived: moReports.quantityReceived,
      receiptLocationName: receiptLocation.name,
      receiptBatchNumber: stockBatches.batchNumber,
      hours: timeReports.hours,
      employeeName: reportEmployee.name,
      userName: users.name,
      purchaseOrderId: moReports.purchaseOrderId,
      purchaseOrderNumber: purchaseOrders.orderNumber,
      createdAt: moReports.createdAt,
      undoneAt: moReports.undoneAt,
      undoneByName: undoneByUser.name,
    })
    .from(moReports)
    .innerJoin(manufacturingOrders, eq(manufacturingOrders.id, moReports.manufacturingOrderId))
    .innerJoin(articles, eq(articles.id, manufacturingOrders.articleId))
    .leftJoin(units, eq(units.id, articles.unitId))
    .leftJoin(moOperations, eq(moOperations.id, moReports.moOperationId))
    .leftJoin(timeReports, eq(timeReports.id, moReports.timeReportId))
    .leftJoin(reportWorkCenter, sql`${reportWorkCenter.id} = ${reportWorkCenterId}`)
    .leftJoin(reportEmployee, sql`${reportEmployee.id} = ${reportEmployeeId}`)
    .leftJoin(users, eq(users.id, moReports.createdBy))
    .leftJoin(undoneByUser, eq(undoneByUser.id, moReports.undoneBy))
    .leftJoin(purchaseOrders, eq(purchaseOrders.id, moReports.purchaseOrderId))
    .leftJoin(receiptLocation, eq(receiptLocation.id, moReports.receiptLocationId))
    .leftJoin(stockBatches, eq(stockBatches.id, moReports.receiptBatchId))
    .where(where)
    .orderBy(
      ...listSortOrder(
        query.sort,
        {
          createdAt: moReports.createdAt,
          type: moReportTypeSql,
          orderNumber: manufacturingOrders.orderNumber,
          articleNumber: articles.articleNumber,
          sequenceNo: moOperations.sequenceNo,
          workCenter: reportWorkCenter.code,
          quantityOk: moReports.quantityOk,
          quantityScrapped: moReports.quantityScrapped,
          quantityReceived: moReports.quantityReceived,
          hours: timeReports.hours,
          reportedBy: sql`coalesce(${reportEmployee.name}, ${users.name})`,
        },
        [desc(moReports.createdAt)],
        moReports.id
      )
    )
    .limit(query.limit)
    .offset(query.offset);

  // The count joins what the filters read (search, resource, employee).
  const countQuery = db
    .select({ total: count() })
    .from(moReports)
    .innerJoin(manufacturingOrders, eq(manufacturingOrders.id, moReports.manufacturingOrderId))
    .innerJoin(articles, eq(articles.id, manufacturingOrders.articleId))
    .leftJoin(moOperations, eq(moOperations.id, moReports.moOperationId))
    .leftJoin(timeReports, eq(timeReports.id, moReports.timeReportId))
    .leftJoin(reportEmployee, sql`${reportEmployee.id} = ${reportEmployeeId}`)
    .leftJoin(users, eq(users.id, moReports.createdBy))
    .leftJoin(purchaseOrders, eq(purchaseOrders.id, moReports.purchaseOrderId))
    .where(where);

  const [rows, totalRows] = await Promise.all([rowsQuery, countQuery]);
  const ids = rows.map((r) => r.id);

  // The material each report drew, per part (location, batch) — the card's
  // Material line, here with the component's base unit.
  const materials = ids.length
    ? await db
        .select({
          moReportId: moReportMaterials.moReportId,
          articleNumber: articles.articleNumber,
          quantity: moReportMaterials.quantity,
          unitCode: units.code,
          locationName: stockLocations.name,
          batchNumber: stockBatches.batchNumber,
          batchKind: stockBatches.kind,
        })
        .from(moReportMaterials)
        .innerJoin(moMaterialConsumptions, eq(moMaterialConsumptions.id, moReportMaterials.materialConsumptionId))
        .innerJoin(articles, eq(articles.id, moMaterialConsumptions.componentArticleId))
        .leftJoin(units, eq(units.id, articles.unitId))
        .leftJoin(stockLocations, eq(stockLocations.id, moReportMaterials.locationId))
        .leftJoin(stockBatches, eq(stockBatches.id, moReportMaterials.batchId))
        .where(inArray(moReportMaterials.moReportId, ids))
        .orderBy(asc(articles.articleNumber), asc(stockLocations.name), asc(stockBatches.batchNumber))
    : [];
  const byReport = new Map<string, ReportLogMaterial[]>();
  for (const { moReportId, ...line } of materials) {
    byReport.set(moReportId, [...(byReport.get(moReportId) ?? []), line]);
  }

  return {
    rows: rows.map((row) => ({ ...row, materials: byReport.get(row.id) ?? [] })),
    total: totalRows[0]!.total,
  };
}
