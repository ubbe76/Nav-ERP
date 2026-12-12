import { createArticleSchema, createCustomerSchema, createWeekScheduleSchema, createWorkCenterSchema, listRequirementsQuerySchema } from "@navet/shared";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db, manufacturingOrders, moOperationPlanDays, salesOrderRows, salesOrders, systemSettings } from "@navet/db";
import { testArticleService, testDocumentPdfService } from "./helpers/services.js";
import { createArticleRepository } from "../src/modules/article/repository/article.repository.js";
import { createArticleService } from "../src/modules/article/service/article.service.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createManufacturingRepository } from "../src/modules/manufacturing/repository/manufacturing.repository.js";
import { createManufacturingService } from "../src/modules/manufacturing/service/manufacturing.service.js";
import { createMailRepository } from "../src/modules/mail/repository/mail.repository.js";
import { createMailService } from "../src/modules/mail/service/mail.service.js";
import { createRegisterRepository } from "../src/modules/register/repository/register.repository.js";
import { createRegisterService } from "../src/modules/register/service/register.service.js";
import { createSalesRepository } from "../src/modules/sales/repository/sales.repository.js";
import { createSalesService } from "../src/modules/sales/service/sales.service.js";
import { markSalesOrderInProduction } from "../src/modules/sales/service/production-transition.js";
import { resolvePrice } from "../src/modules/sales/service/price-resolver.js";
import { createStockRepository } from "../src/modules/stock/repository/stock.repository.js";
import { createStockService } from "../src/modules/stock/service/stock.service.js";
import { createSystemRepository } from "../src/modules/system/repository/system.repository.js";
import { createSystemService } from "../src/modules/system/service/system.service.js";
import { createScheduleRepository } from "../src/modules/timereport/repository/schedule.repository.js";
import { createScheduleService } from "../src/modules/timereport/service/schedule.service.js";
import { createTimeReportRepository } from "../src/modules/timereport/repository/timereport.repository.js";
import { createPlanningRepository } from "../src/modules/planning/repository/planning.repository.js";
import {
  createPlanningService,
  DeliveryTimeChangedError,
  NothingToReserveError,
  SalesOrderNotOpenError,
  type ManufacturingOrderCreator,
  type SalesOrderDateWriter,
  type ManufacturingPlanReader,
} from "../src/modules/planning/service/planning.service.js";
import { lockProductionPlan } from "../src/modules/planning/repository/plan-lock.js";
import { PLANNING_QUEUE_TIME_DAYS_KEY } from "../src/modules/system/service/plan-settings.js";
import { waitForLockWaiter } from "./helpers/year-end.js";
import { parsed } from "./helpers/parsed.js";

// Reservationen (POST /delivery-time-check/apply) against Postgres: the
// check run again under the production_plan lock, a TO per shortage batch
// (children before parents) planned on exactly the days the check booked,
// the KO's Förväntat leveransdatum set and the row I tillverkning — all in
// one transaction. "Today" is pinned to Monday 2030-03-04 as in
// production-plan.integration.test.ts.
const W1 = "2030-03-04";
const W2 = "2030-03-11";
const W3 = "2030-03-18";
const W4 = "2030-03-25";
const TODAY = W1;
// The plan counts in days (#18): 10 h on a free 8 h resource is today and two
// hours of tomorrow, and an operation is ready the day its last minute is
// placed — not on the Friday of that week, as before.
const TEN_HOURS_FROM_TODAY = [
  { date: "2030-03-04", minutes: 480 },
  { date: "2030-03-05", minutes: 120 },
];
const CHILD_READY = "2030-03-05";
// The parent starts on the day its material is ready (R1 is free): Tuesday
// and two hours of Wednesday.
const PARENT_DAYS = [
  { date: "2030-03-05", minutes: 480 },
  { date: "2030-03-06", minutes: 120 },
];
const PARENT_READY = "2030-03-06";
// Shipped the working day after the last ready date; delivered the same day.
const DELIVERY = "2030-03-07";

const articleService = createArticleService(createArticleRepository(db));
const authRepo = createAuthRepository(db);
const systemService = createSystemService(createSystemRepository(db));
const registerService = createRegisterService(createRegisterRepository(db));
const mailService = createMailService(createMailRepository(db), systemService);
const stockService = createStockService(createStockRepository(db));
const salesRepository = createSalesRepository(db);
const auditEntries: { entityType: string; entityId: string | null; action: string; detail?: unknown }[] = [];

const planReaderRef: { current: ManufacturingPlanReader | null } = { current: null };
const mfgService = createManufacturingService(
  createManufacturingRepository(db),
  testDocumentPdfService,
  testArticleService,
  {
    findRowForManufacturing: salesRepository.findRowForManufacturing,
    lockRowForManufacturing: salesRepository.lockRowForManufacturing,
    markInProduction: markSalesOrderInProduction,
  },
  undefined,
  undefined,
  undefined,
  undefined,
  {
    planNewOrderInTx: (tx, moId, given, opts) => planReaderRef.current!.planNewOrderInTx(tx, moId, given, opts),
    replanOrderInTx: (tx, moId) => planReaderRef.current!.replanOrderInTx(tx, moId),
    orderPlanSummaries: (ids) => planReaderRef.current!.orderPlanSummaries(ids),
  }
);
// Built after the manufacturing service so listRows carries the row's
// I tillverkning (the coverage reader), as app.ts wires it.
const salesService = createSalesService(
  salesRepository,
  registerService,
  mailService,
  testDocumentPdfService,
  stockService,
  articleService,
  systemService,
  (query) => resolvePrice(db, query),
  undefined,
  mfgService
);
const scheduleService = createScheduleService(createScheduleRepository(db), createTimeReportRepository(db), {
  isDateLocked: async () => false,
});

function buildPlanning(
  manufacturing: ManufacturingOrderCreator = mfgService,
  salesOrderDates: SalesOrderDateWriter = salesService,
  today: () => string = () => TODAY
) {
  return createPlanningService(createPlanningRepository(db), {
    purchase: {
      createPurchaseOrder: async () => {
        throw new Error("not used");
      },
      addRow: async () => {},
      cancel: async () => {},
    },
    manufacturing,
    requirementsCacheMs: 0,
    today,
    audit: {
      async log(entry) {
        auditEntries.push({ entityType: entry.entityType, entityId: entry.entityId, action: entry.action, detail: entry.detail });
      },
    },
    salesOrderDates,
  });
}
const planningService = buildPlanning();
planReaderRef.current = planningService;

const TRUNCATE = sql`TRUNCATE mo_operation_plan_days, mo_reports, mo_report_materials, mo_operation_scrap, mo_material_consumptions, mo_operations, manufacturing_orders, sales_order_rows, sales_orders, customers, routing_operations, work_centers, production_groups, holidays, week_schedule_days, week_schedules, day_schedule_breaks, day_schedules, stock_transactions, stock_locations, warehouses, bom_components, article_suppliers, articles, users CASCADE`;

// system_settings is not truncated with the rest: the Standardkötid a test
// sets must never reach the next test (or the next file on this worker).
const clearQueueTime = () => db.delete(systemSettings).where(eq(systemSettings.key, PLANNING_QUEUE_TIME_DAYS_KEY));

beforeEach(async () => {
  await db.execute(TRUNCATE);
  await clearQueueTime();
  planReaderRef.current = planningService;
  auditEntries.length = 0;
});
afterAll(async () => {
  await db.execute(TRUNCATE);
  await clearQueueTime();
});

async function planRows(opId: string) {
  const rows = await db
    .select({ date: moOperationPlanDays.planDate, minutes: moOperationPlanDays.minutes })
    .from(moOperationPlanDays)
    .where(eq(moOperationPlanDays.moOperationId, opId))
    .orderBy(moOperationPlanDays.planDate);
  return rows.map((r) => ({ date: r.date, minutes: Number(r.minutes) }));
}

async function allPlanRows() {
  return db.select({ id: moOperationPlanDays.id }).from(moOperationPlanDays);
}

async function allManufacturingOrders() {
  return db.select({ id: manufacturingOrders.id }).from(manufacturingOrders);
}

async function salesOrderRow(id: string) {
  const [row] = await db
    .select({ status: salesOrders.status, expectedDeliveryDate: salesOrders.expectedDeliveryDate, revision: salesOrders.revision })
    .from(salesOrders)
    .where(eq(salesOrders.id, id));
  return row!;
}

// Two resources on a 40 h week; a parent article (Op 10 on R1, 60 min/st)
// made of one child each (Op 10 on R2, 60 min/st) — a KO on the parent is
// a shortage on both levels. `other` loads R1 without being supply.
async function seedWorld() {
  const user = await authRepo.create({
    email: `reserve-${crypto.randomUUID()}@example.com`,
    passwordHash: "not-a-real-hash",
    name: "Säljare",
    role: "admin",
  });
  const day = await scheduleService.createDaySchedule({ code: "D8", name: "Dagtid 8h", startTime: "07:00", endTime: "15:00", breaks: [], active: true });
  const week = await scheduleService.createWeekSchedule(parsed(createWeekScheduleSchema, {
    code: "VS40",
    name: "Veckoschema 40h",
    days: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, dayScheduleId: day.id })),
    active: true,
  }));
  const r1 = await mfgService.createWorkCenter(parsed(createWorkCenterSchema, { code: "101", name: "Kap", weekScheduleId: week.id, capacityFactor: 1, active: true }));
  const r2 = await mfgService.createWorkCenter(parsed(createWorkCenterSchema, { code: "201", name: "Svets", weekScheduleId: week.id, capacityFactor: 1, active: true }));
  const child = await articleService.createArticle(parsed(createArticleSchema, {
    articleNumber: `BARN-${crypto.randomUUID().slice(0, 8)}`,
    name: "Halvfabrikat",
    type: "manufactured",
    active: true,
  }));
  await mfgService.createRoutingOperation(child.id, { sequenceNo: 10, workCenterId: r2.id, setupTime: 0, runTimePerUnit: 60 });
  const parent = await articleService.createArticle(parsed(createArticleSchema, {
    articleNumber: `FAR-${crypto.randomUUID().slice(0, 8)}`,
    name: "Slutprodukt",
    type: "manufactured",
    active: true,
  }));
  await articleService.addBomComponent(parent.id, { componentArticleId: child.id, quantity: 1 });
  await mfgService.createRoutingOperation(parent.id, { sequenceNo: 10, workCenterId: r1.id, setupTime: 0, runTimePerUnit: 60 });
  const other = await articleService.createArticle(parsed(createArticleSchema, {
    articleNumber: `ANNAN-${crypto.randomUUID().slice(0, 8)}`,
    name: "Annan artikel",
    type: "manufactured",
    active: true,
  }));
  await mfgService.createRoutingOperation(other.id, { sequenceNo: 10, workCenterId: r1.id, setupTime: 0, runTimePerUnit: 60 });
  const bought = await articleService.createArticle(parsed(createArticleSchema, {
    articleNumber: `KOP-${crypto.randomUUID().slice(0, 8)}`,
    name: "Köpt artikel",
    type: "purchased",
    active: true,
  }));
  const customer = await salesService.createCustomer(parsed(createCustomerSchema, { name: "Kund AB", active: true }));
  return { user, r1, r2, child, parent, other, bought, customer };
}

async function confirmedOrder(world: Awaited<ReturnType<typeof seedWorld>>, articleId: string, quantity: number, confirm = true) {
  const { order, rows } = await salesService.createQuote(
    { customerId: world.customer.id, confirm, rows: [{ articleId, quantity, unitPrice: 100 }] },
    world.user.id
  );
  return { order, row: rows[0]! };
}

// Styrning (the user's definition 2026-12-01, stock-control.ts): a
// lagerstyrd semi-finished part is never made per order. The check dates the
// row as before, the reservation creates only the orderstyrd TOs, Skapa
// saknade halvfabrikat notes the part, and the behovsberäkning refills it.
describe("reservationen — Styrning", () => {
  it("a lagerstyrd child: same delivery date, only the parent's TO, a note — and the refill is the behovsberäkning's", async () => {
    const world = await seedWorld();
    await articleService.updateArticle(world.child.id, { stockControlled: true });
    const { order, row } = await confirmedOrder(world, world.parent.id, 10);
    const check = await planningService.checkDeliveryTime({ salesOrderId: order.id });
    expect(check.deliveryDate).toBe(DELIVERY);
    expect(check.batches.map((b) => [b.level, b.articleNumber])).toEqual([[1, world.parent.articleNumber]]);
    expect(check.rows[0]!.notes).toContain(
      `${world.child.articleNumber} är lagerstyrd — fylls på i Tillverkningsförslag, ingen tillverkningsorder för ordern`
    );

    const applied = await planningService.applyDeliveryTime(
      { salesOrderId: order.id, deliveryDate: check.deliveryDate!, expectedOrders: check.batches.length },
      world.user.id
    );
    expect(applied.manufacturingOrders).toEqual([
      expect.objectContaining({ articleNumber: world.parent.articleNumber, quantity: 10, level: 1, salesOrderRowId: row.id }),
    ]);
    expect(await allManufacturingOrders()).toHaveLength(1);

    // Skapa saknade halvfabrikat on the parent's TO: a note, never a TO.
    const preview = await planningService.getMissingComponents(applied.manufacturingOrders[0]!.id);
    expect(preview.orders).toEqual([]);
    expect(preview.notes).toEqual([`${world.child.articleNumber} är lagerstyrd (10 st saknas) — fylls på i Tillverkningsförslag`]);

    // The behovsberäkning proposes the refill: the parent's material is a
    // firm need of the child.
    const { rows } = await planningService.listRequirements(parsed(listRequirementsQuerySchema, { limit: 50, offset: 0 }));
    expect(rows.find((r) => r.articleId === world.child.id)).toMatchObject({ proposalKind: "manufacture", proposalQuantity: 10 });
  });
});

describe("reservationen — Skapa tillverkningsordrar för det som saknas", () => {
  it("creates the tree children before parents on the check's days, links level 1 to the row, sets the KO date and logs it", async () => {
    const world = await seedWorld();
    const { order, row } = await confirmedOrder(world, world.parent.id, 10);
    const before = await salesOrderRow(order.id);
    expect(before).toMatchObject({ status: "confirmed", expectedDeliveryDate: null });
    const check = await planningService.checkDeliveryTime({ salesOrderId: order.id });
    expect(check.deliveryDate).not.toBeNull();
    // 10 h on R2 from today for the child (ready Tuesday), then 10 h on R1
    // for the parent once its material is there — ready Wednesday, shipped
    // and delivered on Thursday. (Before #18: ready on the Fridays of week
    // 1 and 2, delivered Monday 2030-03-18.)
    expect(check.batches.map((b) => [b.level, b.articleNumber, b.quantity, b.readyDate])).toEqual([
      [2, world.child.articleNumber, 10, CHILD_READY],
      [1, world.parent.articleNumber, 10, PARENT_READY],
    ]);
    const [childBatch, parentBatch] = check.batches;
    expect(childBatch!.operations.map((o) => o.days)).toEqual([TEN_HOURS_FROM_TODAY]);
    expect(parentBatch!.operations.map((o) => o.days)).toEqual([PARENT_DAYS]);
    expect(check.deliveryDate).toBe(DELIVERY);

    const applied = await planningService.applyDeliveryTime({ salesOrderId: order.id, deliveryDate: check.deliveryDate! }, world.user.id);
    const [childMo, parentMo] = applied.manufacturingOrders;
    // The parent's release warns of the child shortage (its TO has not
    // delivered yet) — a warning, never a refusal.
    expect(applied).toEqual({
      deliveryDate: DELIVERY,
      shipDate: DELIVERY,
      deliveryDateSet: true,
      // No operation has an alternative (#15): the ordinarie run.
      usesAlternatives: false,
      manufacturingOrders: [
        expect.objectContaining({ articleNumber: world.child.articleNumber, quantity: 10, level: 2, salesOrderRowId: null }),
        expect.objectContaining({ articleNumber: world.parent.articleNumber, quantity: 10, level: 1, salesOrderRowId: row.id }),
      ],
      warnings: [`${parentMo!.orderNumber}: Halvfabrikat: behöver 10, tillgängligt 0`],
    });
    // Created in that order: the child's number comes first.
    expect(childMo!.orderNumber < parentMo!.orderNumber).toBe(true);

    const childOrder = (await mfgService.getManufacturingOrder(childMo!.id))!;
    expect(childOrder).toMatchObject({
      status: "released",
      salesOrderRowId: null,
      dueDate: CHILD_READY,
      note: `Skapad från leveranstidskontroll för ${order.orderNumber}`,
    });
    const parentOrder = (await mfgService.getManufacturingOrder(parentMo!.id))!;
    expect(parentOrder).toMatchObject({ status: "released", salesOrderRowId: row.id, dueDate: PARENT_READY, note: null });
    expect(parentOrder.salesOrder).toMatchObject({ id: order.id, orderNumber: order.orderNumber });

    // The plan is the check's allocation, written as given — not re-planned.
    const childOps = await mfgService.listOperations(childMo!.id);
    const parentOps = await mfgService.listOperations(parentMo!.id);
    expect(await planRows(childOps[0]!.id)).toEqual(TEN_HOURS_FROM_TODAY);
    expect(await planRows(parentOps[0]!.id)).toEqual(parentBatch!.operations[0]!.days);
    // The promised days are locked (plan_locked): Planera keeps them.
    expect(childOps[0]).toMatchObject({ plannedStartDate: "2030-03-04", plannedEndDate: CHILD_READY, planLocked: true });
    // The parent starts on the day the child is ready.
    expect(parentOps[0]).toMatchObject({ plannedStartDate: CHILD_READY, plannedEndDate: PARENT_READY, planLocked: true });

    // The KO: the date set without a revision bump, the row I tillverkning.
    expect(await salesOrderRow(order.id)).toEqual({ status: "in_production", expectedDeliveryDate: DELIVERY, revision: before.revision });
    const coverage = await mfgService.coverageForSalesOrderRows([row.id]);
    expect(coverage.get(row.id)?.quantity).toBe(10);
    const rows = await salesService.listRows(order.id);
    expect(rows[0]).toMatchObject({ quantityInProduction: 10 });

    // Each new TO: `created` (article, quantity, date, the KO for level 1), then `released`.
    expect(auditEntries).toEqual([
      {
        entityType: "manufacturing_order",
        entityId: childMo!.orderNumber,
        action: "created",
        detail: { articleNumber: world.child.articleNumber, quantity: 10, dueDate: childOrder.dueDate },
      },
      { entityType: "manufacturing_order", entityId: childMo!.orderNumber, action: "released", detail: undefined },
      {
        entityType: "manufacturing_order",
        entityId: parentMo!.orderNumber,
        action: "created",
        detail: { articleNumber: world.parent.articleNumber, quantity: 10, dueDate: PARENT_READY, salesOrderNumber: order.orderNumber },
      },
      { entityType: "manufacturing_order", entityId: parentMo!.orderNumber, action: "released", detail: undefined },
      {
        entityType: "sales_order",
        entityId: order.orderNumber,
        action: "delivery_time_applied",
        detail: {
          deliveryDate: DELIVERY,
          shipDate: DELIVERY,
          previousDeliveryDate: null,
          manufacturingOrders: [
            { orderNumber: childMo!.orderNumber, articleNumber: world.child.articleNumber, quantity: 10, level: 2 },
            { orderNumber: parentMo!.orderNumber, articleNumber: world.parent.articleNumber, quantity: 10, level: 1 },
          ],
          warnings: [`${parentMo!.orderNumber}: Halvfabrikat: behöver 10, tillgängligt 0`],
        },
      },
    ]);

    // The TOs now cover the row: the same date, nothing left to reserve.
    const again = await planningService.checkDeliveryTime({ salesOrderId: order.id });
    expect(again.deliveryDate).toBe(DELIVERY);
    expect(again.batches).toEqual([]);
    await expect(planningService.applyDeliveryTime({ salesOrderId: order.id, deliveryDate: DELIVERY }, world.user.id)).rejects.toBeInstanceOf(
      NothingToReserveError
    );
    expect(await allManufacturingOrders()).toHaveLength(2);

    // Planera after the reservation: the engine would start the parent
    // today (R1 is free and it knows nothing of the child's material) — the
    // lock keeps the promised days.
    await planningService.planProductionRun(world.user.id);
    expect(await planRows(childOps[0]!.id)).toEqual(TEN_HOURS_FROM_TODAY);
    expect(await planRows(parentOps[0]!.id)).toEqual(PARENT_DAYS);
    const afterPlan = await mfgService.listOperations(parentMo!.id);
    expect(afterPlan[0]).toMatchObject({ plannedEndDate: PARENT_READY, planLocked: true });
    // Lås upp + Planera: the parent is pulled to today — the lock was what
    // held it.
    await planningService.unlockOperation(afterPlan[0]!.id, world.user.id);
    await planningService.planProductionRun(world.user.id);
    expect((await mfgService.listOperations(parentMo!.id))[0]).toMatchObject({ plannedStartDate: "2030-03-04", plannedEndDate: "2030-03-05", planLocked: false });
  });

  // Ordrarna mot kundens datum (leveranstid mot datum, etapp 2): the
  // order's 15 mar holds with 6 working days to spare (earliest 7 mar).
  const PROMISED = "2030-03-15";

  it("keeps the order's date: the TOs are dated against it and left unlocked — the check's days, no replan asked for", async () => {
    const world = await seedWorld();
    const { order } = await confirmedOrder(world, world.parent.id, 10);
    await db.update(salesOrders).set({ expectedDeliveryDate: PROMISED }).where(eq(salesOrders.id, order.id));
    const before = await salesOrderRow(order.id);
    const check = await planningService.checkDeliveryTime({ salesOrderId: order.id });
    expect(check.deliveryDate).toBe(DELIVERY);
    expect(check.promise).toMatchObject({ date: PROMISED, holds: true, marginDays: 6 });

    const applied = await planningService.applyDeliveryTime(
      { salesOrderId: order.id, deliveryDate: DELIVERY, setDeliveryDate: false, lockPlans: false },
      world.user.id
    );
    expect(applied).toMatchObject({ deliveryDate: DELIVERY, deliveryDateSet: false });
    const [childMo, parentMo] = applied.manufacturingOrders;
    // Level 1 finishes on the row's ship date (the customer has no transit:
    // the date itself). The parent starts 15 mar − 2 working days (10 h at
    // 8 h/day) = 13 mar, so the child is due the working day before.
    expect((await mfgService.getManufacturingOrder(parentMo!.id))!.dueDate).toBe(PROMISED);
    expect((await mfgService.getManufacturingOrder(childMo!.id))!.dueDate).toBe("2030-03-12");
    // The days are still the check's — only the färdigdatum moved — and
    // not locked (Lås dagarna off).
    const childOps = await mfgService.listOperations(childMo!.id);
    const parentOps = await mfgService.listOperations(parentMo!.id);
    expect(await planRows(childOps[0]!.id)).toEqual(TEN_HOURS_FROM_TODAY);
    expect(await planRows(parentOps[0]!.id)).toEqual(PARENT_DAYS);
    expect(childOps[0]).toMatchObject({ planLocked: false });
    expect(parentOps[0]).toMatchObject({ planLocked: false });
    // The order keeps its date (and its revision).
    expect(await salesOrderRow(order.id)).toEqual({ status: "in_production", expectedDeliveryDate: PROMISED, revision: before.revision });
    expect(auditEntries.find((e) => e.action === "delivery_time_applied")?.detail).toMatchObject({ deliveryDateKept: true, lockPlans: false });
    expect(auditEntries.find((e) => e.action === "delivery_time_applied")?.detail).not.toHaveProperty("previousDeliveryDate");

    // The TO's färdigdatum is the row's ship date: the follow-up asks for
    // no replan. And the TO card's Flytta halvfabrikaten has no move — the
    // child is due exactly where it would suggest.
    expect((await planningService.getSalesFollowUp(order.id, null)).replans).toEqual([]);
    expect((await planningService.getManufacturingOrderCoverage(parentMo!.id)).moves).toEqual([]);
  });

  it("with Lås dagarna the parts are needed on the parent's locked first day; a row's own date stays when the order's date is set", async () => {
    const world = await seedWorld();
    const { order, row } = await confirmedOrder(world, world.parent.id, 10);
    await db.update(salesOrderRows).set({ expectedDeliveryDate: PROMISED }).where(eq(salesOrderRows.id, row.id));
    const check = await planningService.checkDeliveryTime({ salesOrderId: order.id });
    expect(check.promise).toMatchObject({ holds: true });

    // Left out: the order's date is set and the days locked, as before.
    const applied = await planningService.applyDeliveryTime({ salesOrderId: order.id, deliveryDate: DELIVERY }, world.user.id);
    expect(applied.deliveryDateSet).toBe(true);
    const [childMo, parentMo] = applied.manufacturingOrders;
    // The row's own date is not the order's: it stays and the parent is
    // dated against it.
    expect((await mfgService.getManufacturingOrder(parentMo!.id))!.dueDate).toBe(PROMISED);
    // The parent's locked plan starts on 5 mar, so the child is needed
    // then; the working day before (4 mar) is under the floor today + 2
    // working days of lead time ⇒ 6 mar, as Flytta halvfabrikaten says.
    expect((await mfgService.getManufacturingOrder(childMo!.id))!.dueDate).toBe("2030-03-06");
    expect((await mfgService.listOperations(parentMo!.id))[0]).toMatchObject({ planLocked: true });
    expect(await salesOrderRow(order.id)).toMatchObject({ expectedDeliveryDate: DELIVERY });
    expect((await planningService.getManufacturingOrderCoverage(parentMo!.id)).moves).toEqual([]);
  });

  it("a date the row does not hold keeps the earlier rule: every TO due on its ready day", async () => {
    const world = await seedWorld();
    const { order } = await confirmedOrder(world, world.parent.id, 10);
    await db.update(salesOrders).set({ expectedDeliveryDate: "2030-03-06" }).where(eq(salesOrders.id, order.id));
    const check = await planningService.checkDeliveryTime({ salesOrderId: order.id });
    expect(check.promise).toMatchObject({ holds: false, daysLate: 1 });
    const applied = await planningService.applyDeliveryTime(
      { salesOrderId: order.id, deliveryDate: DELIVERY, setDeliveryDate: false },
      world.user.id
    );
    const [childMo, parentMo] = applied.manufacturingOrders;
    expect((await mfgService.getManufacturingOrder(parentMo!.id))!.dueDate).toBe(PARENT_READY);
    expect((await mfgService.getManufacturingOrder(childMo!.id))!.dueDate).toBe(CHILD_READY);
    expect(await salesOrderRow(order.id)).toMatchObject({ expectedDeliveryDate: "2030-03-06" });
  });

  it("refuses with delivery-time-changed when the number of TOs is not the one the client showed (expectedOrders)", async () => {
    const world = await seedWorld();
    const { order } = await confirmedOrder(world, world.parent.id, 10);
    const check = await planningService.checkDeliveryTime({ salesOrderId: order.id });
    expect(check.batches).toHaveLength(2);
    // The dialog showed one TO (say the child's TO was created in between
    // and the client's result is stale the other way round): refused with
    // the new result, nothing written.
    const failure = await planningService
      .applyDeliveryTime({ salesOrderId: order.id, deliveryDate: check.deliveryDate!, expectedOrders: 1 }, world.user.id)
      .then(() => null, (err: unknown) => err);
    expect(failure).toBeInstanceOf(DeliveryTimeChangedError);
    const changed = failure as DeliveryTimeChangedError;
    expect(changed.orders).toEqual({ expected: 1, actual: 2 });
    expect(changed.message).toBe("Läget har ändrats sedan kontrollen — det skapas nu 2 tillverkningsordrar i stället för 1");
    expect(changed.result.batches).toHaveLength(2);
    expect(await allManufacturingOrders()).toEqual([]);
    expect(await salesOrderRow(order.id)).toMatchObject({ status: "confirmed", expectedDeliveryDate: null });

    // The right count goes through; without the field only the date counts.
    const applied = await planningService.applyDeliveryTime(
      { salesOrderId: order.id, deliveryDate: check.deliveryDate!, expectedOrders: 2 },
      world.user.id
    );
    expect(applied.manufacturingOrders).toHaveLength(2);
  });

  it("refuses with delivery-time-changed when a TO created in between moved the date — nothing is written", async () => {
    const world = await seedWorld();
    const { order } = await confirmedOrder(world, world.parent.id, 10);
    const check = await planningService.checkDeliveryTime({ salesOrderId: order.id });
    expect(check.deliveryDate).toBe(DELIVERY);
    // Fills R1 this week and the next: the parent's operation now starts on
    // Monday of week 3 (ready Tuesday, delivered Wednesday 03-20).
    await mfgService.createManufacturingOrder({ articleId: world.other.id, quantity: 80, dueDate: "2030-04-30" }, world.user.id);
    const LATER = "2030-03-20";

    const failure = await planningService
      .applyDeliveryTime({ salesOrderId: order.id, deliveryDate: check.deliveryDate! }, world.user.id)
      .then(() => null, (err: unknown) => err);
    expect(failure).toBeInstanceOf(DeliveryTimeChangedError);
    const changed = failure as DeliveryTimeChangedError;
    expect(changed.deliveryDate).toBe(LATER);
    expect(changed.result.deliveryDate).toBe(LATER);
    expect(changed.result.batches).toHaveLength(2);
    expect(changed.message).toContain(LATER);

    expect(await allManufacturingOrders()).toHaveLength(1);
    expect(await salesOrderRow(order.id)).toMatchObject({ status: "confirmed", expectedDeliveryDate: null });
    expect(auditEntries).toEqual([]);

    // The new date is accepted, with the new result's days.
    const applied = await planningService.applyDeliveryTime({ salesOrderId: order.id, deliveryDate: LATER }, world.user.id);
    expect(applied.manufacturingOrders).toHaveLength(2);
    const parentOps = await mfgService.listOperations(applied.manufacturingOrders[1]!.id);
    expect(await planRows(parentOps[0]!.id)).toEqual(changed.result.batches[1]!.operations[0]!.days);
    expect(parentOps[0]).toMatchObject({ plannedStartDate: W3, plannedEndDate: "2030-03-19" });
    expect(await salesOrderRow(order.id)).toMatchObject({ status: "in_production", expectedDeliveryDate: LATER });
  });

  it("is all or nothing: a failure on the second TO (the parent) leaves no TO, no plan rows and no date", async () => {
    const world = await seedWorld();
    const { order } = await confirmedOrder(world, world.parent.id, 10);
    const check = await planningService.checkDeliveryTime({ salesOrderId: order.id });
    let calls = 0;
    const failing = buildPlanning({
      ...mfgService,
      createManufacturingOrderInTx: async (tx, input, createdBy, opts) => {
        calls += 1;
        if (calls === 2) throw new Error("nivå 1 sprack");
        return mfgService.createManufacturingOrderInTx(tx, input, createdBy, opts);
      },
    });
    await expect(failing.applyDeliveryTime({ salesOrderId: order.id, deliveryDate: check.deliveryDate! }, world.user.id)).rejects.toThrow("nivå 1 sprack");
    expect(calls).toBe(2);
    expect(await allManufacturingOrders()).toEqual([]);
    expect(await allPlanRows()).toEqual([]);
    expect(await salesOrderRow(order.id)).toMatchObject({ status: "confirmed", expectedDeliveryDate: null });
    expect(auditEntries).toEqual([]);

    // The same when the last step — the KO date — fails.
    const dateFails = buildPlanning(mfgService, {
      lockRowsInTx: salesService.lockRowsInTx,
      async setExpectedDeliveryDateInTx() {
        throw new Error("datumet sprack");
      },
    });
    await expect(dateFails.applyDeliveryTime({ salesOrderId: order.id, deliveryDate: check.deliveryDate! }, world.user.id)).rejects.toThrow("datumet sprack");
    expect(await allManufacturingOrders()).toEqual([]);
    expect(await allPlanRows()).toEqual([]);
    expect(await salesOrderRow(order.id)).toMatchObject({ status: "confirmed", expectedDeliveryDate: null });
  });

  it("refuses nothing-to-reserve when the shortage is bought, and refuses a quote or a cancelled order", async () => {
    const world = await seedWorld();
    const { order } = await confirmedOrder(world, world.bought.id, 5);
    const check = await planningService.checkDeliveryTime({ salesOrderId: order.id });
    expect(check.batches).toEqual([]);
    expect(check.deliveryDate).not.toBeNull();
    await expect(planningService.applyDeliveryTime({ salesOrderId: order.id, deliveryDate: check.deliveryDate! }, world.user.id)).rejects.toBeInstanceOf(
      NothingToReserveError
    );
    expect(await salesOrderRow(order.id)).toMatchObject({ expectedDeliveryDate: null });

    // A quote can be checked but not reserved against (Skapa TO needs a
    // confirmed order); the message says so.
    const quote = await confirmedOrder(world, world.parent.id, 10, false);
    expect((await planningService.checkDeliveryTime({ salesOrderId: quote.order.id })).batches).toHaveLength(2);
    await expect(planningService.applyDeliveryTime({ salesOrderId: quote.order.id, deliveryDate: W2 }, world.user.id)).rejects.toMatchObject({
      name: "SalesOrderNotOpenError",
      status: "quote",
      message: expect.stringContaining("inte bekräftad"),
    });
    await salesService.cancel(quote.order.id, world.user.id);
    await expect(planningService.applyDeliveryTime({ salesOrderId: quote.order.id, deliveryDate: W2 }, world.user.id)).rejects.toBeInstanceOf(
      SalesOrderNotOpenError
    );
    await expect(planningService.applyDeliveryTime({ salesOrderId: crypto.randomUUID(), deliveryDate: W2 }, world.user.id)).rejects.toMatchObject({
      name: "SalesOrderNotFoundError",
    });
    expect(await allManufacturingOrders()).toEqual([]);
  });

  it("plans the TO by the engine with a warning when the given days do not match its operations (template changed)", async () => {
    const world = await seedWorld();
    const created = await db.transaction((tx) =>
      mfgService.createManufacturingOrderInTx(tx, { articleId: world.parent.id, quantity: 10, dueDate: W2 }, world.user.id, {
        plannedDays: [{ sequenceNo: 99, days: [{ date: W2, minutes: 600 }] }],
      })
    );
    expect(created.releaseWarnings).toEqual([
      "Halvfabrikat: behöver 10, tillgängligt 0",
      expect.stringContaining("stämmer inte med leveranstidskontrollens"),
    ]);
    const ops = await mfgService.listOperations(created.id);
    // The engine's own plan: from today, on free capacity.
    expect(await planRows(ops[0]!.id)).toEqual(TEN_HOURS_FROM_TODAY);
  });
});

// --- Standardkötiden i kontrollen och reservationen (#18, etapp 2) ---------
// The check walks the chain Planera walks: the next operation starts the
// working day after the previous one is ready plus the Standardkötid, read
// by the run that uses it (in the reservation: inside the transaction, under
// the production_plan lock). KEDJA: Op 10 on R1, Op 20 on R2, Op 30 on R1,
// 4 h each; a KO of 1.
const FOUR_HOURS = (date: string) => [{ date, minutes: 240 }];

async function seedChain() {
  const world = await seedWorld();
  const chain = await articleService.createArticle(parsed(createArticleSchema, {
    articleNumber: `KEDJA-${crypto.randomUUID().slice(0, 8)}`,
    name: "Tre operationer",
    type: "manufactured",
    active: true,
  }));
  await mfgService.createRoutingOperation(chain.id, { sequenceNo: 10, workCenterId: world.r1.id, setupTime: 240, runTimePerUnit: 0 });
  await mfgService.createRoutingOperation(chain.id, { sequenceNo: 20, workCenterId: world.r2.id, setupTime: 240, runTimePerUnit: 0 });
  await mfgService.createRoutingOperation(chain.id, { sequenceNo: 30, workCenterId: world.r1.id, setupTime: 240, runTimePerUnit: 0 });
  const { order, row } = await confirmedOrder(world, chain.id, 1);
  return { ...world, chain, order, row };
}

const batchDays = (check: { batches: { operations: { days: { date: string; minutes: number }[] }[] }[] }) =>
  check.batches[0]!.operations.map((o) => o.days);

async function orderPlan(moId: string) {
  const ops = await mfgService.listOperations(moId);
  return Promise.all(ops.map((o) => planRows(o.id)));
}

describe("Standardkötiden i Leveranstidskontrollen (#18)", () => {
  it.each([
    // Queue 0: the working day after. 1: + a day, twice. 0.5: ceil(0.5) = 1
    // before Op 20, ceil(1.0) − 1 = 0 before Op 30 (rounded on the sum, S4).
    [0, ["2030-03-04", "2030-03-05", "2030-03-06"], "2030-03-07"],
    [1, ["2030-03-04", "2030-03-06", "2030-03-08"], "2030-03-11"],
    [0.5, ["2030-03-04", "2030-03-06", "2030-03-07"], "2030-03-08"],
  ])("the check's klar-dag is the day a TO created right after gets from Planera (queue %s)", async (queueDays, dates, delivery) => {
    const w = await seedChain();
    if (queueDays > 0) await systemService.updateSettings({ planningQueueTimeDays: queueDays });
    const check = await planningService.checkDeliveryTime({ salesOrderId: w.order.id });
    expect(batchDays(check)).toEqual(dates.map(FOUR_HOURS));
    expect(check.rows[0]!.readyDate).toBe(dates[2]);
    expect(check.batches[0]!.readyDate).toBe(dates[2]);
    expect(check).toMatchObject({ shipDate: delivery, deliveryDate: delivery });

    // A TO for the same article and quantity, planned by the engine in its
    // own create transaction: the same days, the same finish.
    const mo = await mfgService.createManufacturingOrder({ articleId: w.chain.id, quantity: 1 }, w.user.id);
    expect(await orderPlan(mo.id)).toEqual(batchDays(check));
    const ops = await mfgService.listOperations(mo.id);
    expect(ops.map((o) => [o.plannedStartDate, o.plannedEndDate, o.planLocked])).toEqual(dates.map((d) => [d, d, false]));
    expect((await planningService.orderPlanSummaries([mo.id])).get(mo.id)).toMatchObject({ plannedFinish: check.rows[0]!.readyDate });
    // Planera again gives the same plan.
    await planningService.planProductionRun(w.user.id);
    expect(await orderPlan(mo.id)).toEqual(batchDays(check));
  });

  it("on a Friday with a queue time: the gaps count working days over the weekend — the check and Planera alike", async () => {
    const w = await seedChain();
    await systemService.updateSettings({ planningQueueTimeDays: 1 });
    const friday = buildPlanning(mfgService, salesService, () => "2030-03-08");
    planReaderRef.current = friday; // the new TO is planned by the same clock
    const check = await friday.checkDeliveryTime({ salesOrderId: w.order.id });
    // Friday; the working day after is Monday, + 1 = Tuesday; then Thursday.
    expect(batchDays(check)).toEqual(["2030-03-08", "2030-03-12", "2030-03-14"].map(FOUR_HOURS));
    expect(check).toMatchObject({ shipDate: "2030-03-15", deliveryDate: "2030-03-15" });
    const mo = await mfgService.createManufacturingOrder({ articleId: w.chain.id, quantity: 1 }, w.user.id);
    expect(await orderPlan(mo.id)).toEqual(batchDays(check));
  });

  it("the reservation's TO has exactly the check's days with a queue time, is locked and in time", async () => {
    const w = await seedChain();
    await systemService.updateSettings({ planningQueueTimeDays: 1 });
    const check = await planningService.checkDeliveryTime({ salesOrderId: w.order.id });
    expect(check.deliveryDate).toBe("2030-03-11");
    const applied = await planningService.applyDeliveryTime(
      { salesOrderId: w.order.id, deliveryDate: check.deliveryDate!, expectedOrders: 1 },
      w.user.id
    );
    const mo = applied.manufacturingOrders[0]!;
    expect(applied.warnings).toEqual([]);
    expect(await orderPlan(mo.id)).toEqual(batchDays(check));
    const ops = await mfgService.listOperations(mo.id);
    expect(ops.map((o) => [o.sequenceNo, o.plannedStartDate, o.plannedEndDate, o.planLocked])).toEqual([
      [10, "2030-03-04", "2030-03-04", true],
      [20, "2030-03-06", "2030-03-06", true],
      [30, "2030-03-08", "2030-03-08", true],
    ]);
    // The TO is due the day the check said it is ready — and the plan's
    // finish is that day, so it is not Sen (the status reads the same queue).
    expect(await mfgService.getManufacturingOrder(mo.id)).toMatchObject({ dueDate: "2030-03-08" });
    expect((await planningService.orderPlanSummaries([mo.id])).get(mo.id)).toMatchObject({
      plannedStartDate: "2030-03-04",
      plannedEndDate: "2030-03-08",
      plannedFinish: "2030-03-08",
      late: false,
    });
    // Planera keeps the promised days.
    const run = await planningService.planProductionRun(w.user.id);
    expect(run.warnings.filter((x) => x.kind === "late" || x.kind === "sequence")).toEqual([]);
    expect(await orderPlan(mo.id)).toEqual(batchDays(check));
    expect(await salesOrderRow(w.order.id)).toMatchObject({ status: "in_production", expectedDeliveryDate: "2030-03-11" });
  });

  it("the Standardkötid changed between the check and the reservation: 409 delivery-time-changed with the new check — only when the date moves", async () => {
    const w = await seedChain();
    const check = await planningService.checkDeliveryTime({ salesOrderId: w.order.id });
    expect(check.deliveryDate).toBe("2030-03-07");
    // A one-operation order is checked too: no gap, so the queue cannot move it.
    const single = await confirmedOrder(w, w.other.id, 4);
    const singleCheck = await planningService.checkDeliveryTime({ salesOrderId: single.order.id });
    expect(singleCheck.deliveryDate).toBe("2030-03-05");

    await systemService.updateSettings({ planningQueueTimeDays: 1 });
    const failure = await planningService
      .applyDeliveryTime({ salesOrderId: w.order.id, deliveryDate: check.deliveryDate!, expectedOrders: 1 }, w.user.id)
      .then(() => null, (err: unknown) => err);
    expect(failure).toBeInstanceOf(DeliveryTimeChangedError);
    const changed = failure as DeliveryTimeChangedError;
    // Read under the lock, in the reservation's transaction: the new queue.
    expect(changed.deliveryDate).toBe("2030-03-11");
    expect(changed.result).toMatchObject({ shipDate: "2030-03-11", deliveryDate: "2030-03-11" });
    expect(batchDays(changed.result)).toEqual(["2030-03-04", "2030-03-06", "2030-03-08"].map(FOUR_HOURS));
    expect(await allManufacturingOrders()).toEqual([]);
    expect(await allPlanRows()).toEqual([]);
    expect(await salesOrderRow(w.order.id)).toMatchObject({ status: "confirmed", expectedDeliveryDate: null });
    expect(auditEntries).toEqual([]);

    // The date that did not move goes through with the new setting.
    const one = await planningService.applyDeliveryTime({ salesOrderId: single.order.id, deliveryDate: singleCheck.deliveryDate! }, w.user.id);
    expect(await orderPlan(one.manufacturingOrders[0]!.id)).toEqual(batchDays(singleCheck));
    // And the new date of the chain, on the new check's days (R1 has the
    // other TO's four hours today — Op 10 still fits beside them).
    const again = await planningService.checkDeliveryTime({ salesOrderId: w.order.id });
    expect(again.deliveryDate).toBe("2030-03-11");
    const applied = await planningService.applyDeliveryTime({ salesOrderId: w.order.id, deliveryDate: "2030-03-11" }, w.user.id);
    expect(await orderPlan(applied.manufacturingOrders[0]!.id)).toEqual(batchDays(again));
  });

  it("races a new TO under the production_plan lock with a queue time: the rerun sees it and the gaps move with it", async () => {
    const w = await seedChain();
    await systemService.updateSettings({ planningQueueTimeDays: 1 });
    const check = await planningService.checkDeliveryTime({ salesOrderId: w.order.id });
    expect(check.deliveryDate).toBe("2030-03-11");

    // A TO of 8 h on R1 is being created — its transaction holds the lock
    // (and has planned it on today) while the reservation starts.
    let open!: () => void;
    const holding = new Promise<void>((resolve) => (open = resolve));
    let created!: () => void;
    const inside = new Promise<void>((resolve) => (created = resolve));
    const concurrent = db.transaction(async (tx) => {
      await lockProductionPlan(tx);
      await mfgService.createManufacturingOrderInTx(tx, { articleId: w.other.id, quantity: 8 }, w.user.id);
      created();
      await holding;
    });
    await inside;
    const reservation = planningService.applyDeliveryTime({ salesOrderId: w.order.id, deliveryDate: check.deliveryDate!, expectedOrders: 1 }, w.user.id);
    // Released even when the wait fails, so the open transaction never hangs the file.
    await waitForLockWaiter().finally(open);
    const [first, second] = await Promise.allSettled([concurrent, reservation]);
    expect(first.status).toBe("fulfilled");
    expect(second.status).toBe("rejected");
    const changed = (second as PromiseRejectedResult).reason as DeliveryTimeChangedError;
    expect(changed).toBeInstanceOf(DeliveryTimeChangedError);
    // R1 is full today: Op 10 on Tuesday, and the whole chain a day later —
    // Thursday, then Monday (the working day after Thursday + 1).
    expect(batchDays(changed.result)).toEqual(["2030-03-05", "2030-03-07", "2030-03-11"].map(FOUR_HOURS));
    expect(changed.deliveryDate).toBe("2030-03-12");
    expect(await allManufacturingOrders()).toHaveLength(1); // the concurrent TO only
    expect(await salesOrderRow(w.order.id)).toMatchObject({ status: "confirmed", expectedDeliveryDate: null });

    const applied = await planningService.applyDeliveryTime({ salesOrderId: w.order.id, deliveryDate: "2030-03-12", expectedOrders: 1 }, w.user.id);
    expect(await orderPlan(applied.manufacturingOrders[0]!.id)).toEqual(batchDays(changed.result));
    expect((await mfgService.listOperations(applied.manufacturingOrders[0]!.id)).every((o) => o.planLocked)).toBe(true);
  });
});
