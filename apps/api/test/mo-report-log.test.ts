import { completeOperationSchema, createArticleSchema, createStockLocationSchema, createWorkCenterSchema, stampOutSchema } from "@navet/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db, moOperations, moReports, permissionGroups } from "@navet/db";
import { buildApp } from "../src/app.js";
import { createArticleRepository } from "../src/modules/article/repository/article.repository.js";
import { createArticleService } from "../src/modules/article/service/article.service.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { createManufacturingRepository } from "../src/modules/manufacturing/repository/manufacturing.repository.js";
import { createManufacturingService } from "../src/modules/manufacturing/service/manufacturing.service.js";
import { moReportLabel as apiLabel } from "../src/modules/manufacturing/service/export-columns.js";
import { createStockRepository } from "../src/modules/stock/repository/stock.repository.js";
import { createStockService } from "../src/modules/stock/service/stock.service.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";
import { stockholmToday } from "../src/modules/system/service/delivery-days.js";
import { createTimeReportRepository } from "../src/modules/timereport/repository/timereport.repository.js";
import { createTimeReportService } from "../src/modules/timereport/service/timereport.service.js";
import {
  MO_REPORT_TYPE_LABELS,
  moReportLabel as webLabel,
  moReportType,
  type MoReportKind,
  type MoReportLogRow,
  type MoReportSource,
} from "../../web/lib/moReportLog";
import { parsed } from "./helpers/parsed.js";
import { expectXlsxMatchesCsv } from "./helpers/read-xlsx.js";
import { testArticleService, testDocumentPdfService } from "./helpers/services.js";

// Rapporteringslogg (Tillverkning → Rapporteringslogg, the user 2026-12-09):
// GET /manufacturing-reports is the TO card's Rapporteringar across every
// order — the same rows, typed by ONE rule (moReportTypeSql), filtered on
// date, type, resource, employee and undone, sorted and exported.

const PASSWORD = "correcthorsebattery";
const articleService = createArticleService(createArticleRepository(db));
const stockService = createStockService(createStockRepository(db));
const authRepo = createAuthRepository(db);
const authService = createAuthService(authRepo, "unused", createAuditRepository(db));
const mfgService = createManufacturingService(
  createManufacturingRepository(db),
  testDocumentPdfService,
  testArticleService,
  undefined as never,
  createAuditRepository(db)
);
const timeReportService = createTimeReportService(createTimeReportRepository(db), mfgService, { isDateLocked: async () => false }, { log: async () => {} });

const TRUNCATE = sql`TRUNCATE mo_reports, mo_report_materials, mo_operation_scrap, attendance_sessions, stamp_sessions, time_reports, employees, mo_material_consumptions, mo_operations, manufacturing_orders, routing_operations, work_centers, production_groups, stock_transactions, stock_locations, warehouses, bom_components, articles, audit_log, user_settings, users CASCADE`;
const DELETE_GROUPS = sql`DELETE FROM permission_groups WHERE code LIKE 'RLOG%'`;

let app: ReturnType<typeof buildApp>;
beforeAll(async () => {
  app = buildApp();
  await app.ready();
});
beforeEach(async () => {
  await db.execute(TRUNCATE);
  await db.execute(DELETE_GROUPS);
});
afterAll(async () => {
  await app.close();
  await db.execute(TRUNCATE);
  await db.execute(DELETE_GROUPS);
});

async function login(email: string) {
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PASSWORD } });
  expect(res.statusCode).toBe(200);
  return `session=${res.cookies.find((c) => c.name === "session")!.value}`;
}
async function adminCookie() {
  const email = `admin-${crypto.randomUUID()}@example.com`;
  await authService.createUser({ email, password: PASSWORD, name: "Admin", role: "admin" });
  return login(email);
}
async function userCookie(permissions: string[]) {
  const [group] = await db
    .insert(permissionGroups)
    .values({ code: `RLOG${crypto.randomUUID().slice(0, 6)}`, name: "Logg", permissions })
    .returning();
  const email = `user-${crypto.randomUUID()}@example.com`;
  await authService.createUser({ email, password: PASSWORD, name: "Användare", role: "user", permissionGroupId: group!.id });
  return login(email);
}
const get = (cookie: string, url: string) => app.inject({ url: `/api/v1${url}`, headers: { cookie } });
async function logOf(cookie: string, query = ""): Promise<{ rows: MoReportLogRow[]; total: number }> {
  const res = await get(cookie, `/manufacturing-reports${query}`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

// Two TOs for the same product: op 10 on Svets (component linked), op 20 on
// Kap. On the first: Anna stamps out 2 OK on op 10, the card's Slutför
// operation reports 1 on op 20 (received), a manual draw and Slutför order;
// on the second, Bo stamps out on op 10.
async function world() {
  const user = await authRepo.create({ email: `rlog-${crypto.randomUUID()}@example.com`, passwordHash: "x", name: "Ledare", role: "supervisor" });
  const warehouse = await stockService.createWarehouse({ name: "Huvudlager", active: true });
  const location = await stockService.createLocation(parsed(createStockLocationSchema, { warehouseId: warehouse!.id, name: "A1", active: true }));
  const suffix = crypto.randomUUID().slice(0, 8);
  const component = await articleService.createArticle(
    parsed(createArticleSchema, { articleNumber: `KOMP-${suffix}`, name: "Komponent", type: "purchased", defaultLocationId: location.id, active: true })
  );
  const product = await articleService.createArticle(
    parsed(createArticleSchema, { articleNumber: `STOL-${suffix}`, name: "Stol", type: "manufactured", defaultLocationId: location.id, active: true })
  );
  const svets = await mfgService.createWorkCenter(parsed(createWorkCenterSchema, { code: "100", name: "Svets", active: true }));
  const kap = await mfgService.createWorkCenter(parsed(createWorkCenterSchema, { code: "200", name: "Kap", active: true }));
  const op10 = await mfgService.createRoutingOperation(product.id, { sequenceNo: 10, workCenterId: svets.id, setupTime: 10, runTimePerUnit: 2 });
  await mfgService.createRoutingOperation(product.id, { sequenceNo: 20, workCenterId: kap.id, setupTime: 5, runTimePerUnit: 1 });
  await articleService.addBomComponent(product.id, { componentArticleId: component.id, quantity: 2, routingOperationId: op10.id });
  await stockService.recordTransaction({ articleId: component.id, locationId: location.id, quantityDelta: 100, transactionType: "inventory_adjustment" });
  const anna = await timeReportService.createEmployee({ employeeNumber: "101", name: "Anna", active: true });
  const bo = await timeReportService.createEmployee({ employeeNumber: "102", name: "Bo", active: true });

  const first = await mfgService.createManufacturingOrder({ articleId: product.id, quantity: 5 }, user.id);
  const second = await mfgService.createManufacturingOrder({ articleId: product.id, quantity: 3 }, user.id);
  const opsOf = async (orderId: string) => (await mfgService.listOperations(orderId)).sort((a, b) => a.sequenceNo - b.sequenceNo);
  const [f10, f20] = await opsOf(first.id);
  const [s10] = await opsOf(second.id);

  const stamp = async (employeeId: string, operationId: string, input: object) => {
    const session = await timeReportService.stampIn({ employeeId, moOperationId: operationId }, user.id);
    return timeReportService.stampOut(session.id, parsed(stampOutSchema, input), user.id);
  };
  await stamp(anna.id, f10!.id, { quantityOk: 2 });
  const completed = await mfgService.completeOperation(f20!.id, parsed(completeOperationSchema, { quantityCompleted: 1 }), user.id);
  const [material] = await mfgService.listMaterialConsumptions(first.id);
  await mfgService.consumeMaterial(first.id, material!.id, { quantity: 1 }, user.id);
  await mfgService.complete(first.id, { quantity: 0 }, user.id);
  await stamp(bo.id, s10!.id, {});
  return { user, product, component, svets, kap, anna, bo, first, second, f10: f10!, f20: f20!, s10: s10!, completed };
}

describe("GET /manufacturing-reports", () => {
  it("lists every order's reports newest first with the card's rows, typed by one rule", async () => {
    const w = await world();
    const cookie = await adminCookie();
    const log = await logOf(cookie);

    expect(log.total).toBe(5);
    expect(log.rows.map((r) => [r.orderNumber, r.type, r.sequenceNo, r.workCenterCode, Number(r.quantityOk), Number(r.quantityReceived)])).toEqual([
      [w.second.orderNumber, "stamp", 10, "100", 0, 0],
      [w.first.orderNumber, "completion", null, null, 0, 0],
      [w.first.orderNumber, "material", null, null, 0, 0],
      [w.first.orderNumber, "operation", 20, "200", 1, 1],
      [w.first.orderNumber, "stamp", 10, "100", 2, 0],
    ]);
    const anna = log.rows.at(-1)!;
    expect(anna.employeeName).toBe("Anna");
    expect(anna.hours).not.toBeNull();
    expect(anna.articleNumber).toBe(w.product.articleNumber);
    expect(anna.unitCode).not.toBeNull();
    // Material drawn by the stamp (2 per unit × 2 OK) and the manual draw.
    expect(anna.materials.map((m) => [m.articleNumber, Number(m.quantity), m.locationName])).toEqual([[w.component.articleNumber, 4, "A1"]]);
    expect(log.rows[2]!.materials.map((m) => Number(m.quantity))).toEqual([1]);
    // The card's own list for the same order is the same reports.
    const card = await mfgService.listReports(w.first.id);
    expect(log.rows.filter((r) => r.manufacturingOrderId === w.first.id).map((r) => r.id)).toEqual(card.map((r) => r.id));
    for (const row of log.rows) {
      expect(row.type).toBe(moReportType(row.kind, row.source));
      expect(webLabel(row)).toBe(apiLabel(row));
    }
  });

  it("filters on type, resource, employee, date, undone and search", async () => {
    const w = await world();
    const cookie = await adminCookie();
    const ids = async (query: string) => (await logOf(cookie, query)).rows.map((r) => `${r.orderNumber}:${r.type}`);

    expect(await ids("?type=stamp")).toEqual([`${w.second.orderNumber}:stamp`, `${w.first.orderNumber}:stamp`]);
    expect(await ids("?type=material,completion")).toEqual([`${w.first.orderNumber}:completion`, `${w.first.orderNumber}:material`]);
    expect(await ids(`?workCenterId=${w.kap.id}`)).toEqual([`${w.first.orderNumber}:operation`]);
    expect(await ids(`?employeeId=${w.bo.id}`)).toEqual([`${w.second.orderNumber}:stamp`]);
    expect(await ids(`?search=${w.second.orderNumber}`)).toEqual([`${w.second.orderNumber}:stamp`]);
    expect(await ids("?search=Anna")).toEqual([`${w.first.orderNumber}:stamp`]);

    const today = stockholmToday();
    expect((await logOf(cookie, `?from=${today}&to=${today}`)).total).toBe(5);
    const yesterday = new Date(`${today}T12:00:00Z`);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const day = yesterday.toISOString().slice(0, 10);
    expect((await logOf(cookie, `?to=${day}`)).total).toBe(0);
    expect((await logOf(cookie, `?from=${day}`)).total).toBe(5);

    // Ångra keeps the row (struck through); Dölj ångrade hides it.
    await mfgService.undoReport(w.first.id, (await mfgService.listReports(w.first.id))[0]!.id, w.user.id);
    const all = await logOf(cookie, `?manufacturingOrderId=${w.first.id}`);
    expect(all.total).toBe(4);
    expect(all.rows[0]!.undoneAt).not.toBeNull();
    expect(all.rows[0]!.undoneByName).toBe("Ledare");
    expect((await logOf(cookie, `?manufacturingOrderId=${w.first.id}&hideUndone=true`)).total).toBe(3);
    expect((await logOf(cookie, `?articleId=${w.product.id}&hideUndone=true`)).total).toBe(4);
  });

  it("puts a stamp on the resource it was made on, even after the operation switched", async () => {
    const w = await world();
    const cookie = await adminCookie();
    // The operation moves to Kap after Anna's stamp on Svets.
    await db.update(moOperations).set({ workCenterId: w.kap.id }).where(eq(moOperations.id, w.f10.id));
    const stamp = (await logOf(cookie, `?type=stamp&employeeId=${w.anna.id}`)).rows[0]!;
    expect(stamp.workCenterCode).toBe("100");
    expect((await logOf(cookie, `?workCenterId=${w.svets.id}`)).rows.map((r) => r.employeeName)).toEqual(["Bo", "Anna"]);
  });

  it("sorts on the list's columns, empty last, and pages with a stable order", async () => {
    await world();
    const cookie = await adminCookie();
    expect((await logOf(cookie, "?sort=sequenceNo")).rows.map((r) => r.sequenceNo)).toEqual([10, 10, 20, null, null]);
    expect((await logOf(cookie, "?sort=-sequenceNo")).rows.map((r) => r.sequenceNo)).toEqual([20, 10, 10, null, null]);
    expect((await logOf(cookie, "?sort=reportedBy")).rows.map((r) => r.employeeName ?? r.userName)).toEqual(["Anna", "Bo", "Ledare", "Ledare", "Ledare"]);
    const pages = [...(await logOf(cookie, "?limit=2")).rows, ...(await logOf(cookie, "?limit=2&offset=2")).rows, ...(await logOf(cookie, "?limit=2&offset=4")).rows];
    expect(pages.map((r) => r.id)).toEqual((await logOf(cookie)).rows.map((r) => r.id));
    expect((await get(cookie, "/manufacturing-reports?sort=nope")).statusCode).toBe(400);
    expect((await get(cookie, "/manufacturing-reports?type=nope")).statusCode).toBe(400);
    expect((await get(cookie, "/manufacturing-reports?from=igår")).statusCode).toBe(400);
  });

  it("exports the filtered log as CSV and Excel", async () => {
    const w = await world();
    const cookie = await adminCookie();
    const csv = await get(cookie, "/manufacturing-reports/csv?type=stamp");
    expect(csv.statusCode).toBe(200);
    const lines = csv.body.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toBe("Tid;Rapportering;Tillverkningsorder;Artikelnummer;Benämning;Operation;Resurs;OK;Kasserat;Inlevererat;Enhet;Timmar;Material;Av;Ångrad;Ångrad av");
    expect(lines).toHaveLength(3);
    expect(lines[2]).toContain(`;Utstämpling;${w.first.orderNumber};${w.product.articleNumber};Stol;10;100 Svets;2;0;0;`);
    expect(lines[2]).toContain(`;${w.component.articleNumber} 4`);
    expect(lines[2]).toContain(";Anna;");
    const xlsx = await get(cookie, "/manufacturing-reports/xlsx?type=stamp");
    expect(xlsx.statusCode).toBe(200);
    await expectXlsxMatchesCsv(xlsx.rawPayload, csv.body);
  });

  it("is read like a TO: office and the verkstadsprofil, not the terminal alone", async () => {
    await world();
    expect((await get(await userCookie(["tillverkningsorder_las"]), "/manufacturing-reports")).statusCode).toBe(200);
    expect((await get(await userCookie(["inkop"]), "/manufacturing-reports")).statusCode).toBe(200);
    expect((await get(await userCookie(["terminal"]), "/manufacturing-reports")).statusCode).toBe(403);
    expect((await app.inject({ url: "/api/v1/manufacturing-reports" })).statusCode).toBe(401);
    // The export is the module's read (office) — the list page hides it otherwise.
    expect((await get(await userCookie(["tillverkningsorder_las"]), "/manufacturing-reports/csv")).statusCode).toBe(403);
  });
});

describe("the report's label", () => {
  it("is the same on the TO card, in the log and in the export, and every type has a filter label", () => {
    const kinds: MoReportKind[] = ["operation", "completion", "material"];
    const sources: MoReportSource[] = ["terminal", "card", "purchase_receipt", "migration", "auto_close", "stamp_correction", "manual_report"];
    const seen = new Set<string>();
    for (const kind of kinds) {
      for (const source of sources) {
        const type = moReportType(kind, source);
        seen.add(type);
        expect(webLabel({ kind, source, purchaseOrderNumber: "IO-1001" })).toBe(apiLabel({ type, kind, purchaseOrderNumber: "IO-1001" }));
      }
    }
    expect([...seen].sort()).toEqual(Object.keys(MO_REPORT_TYPE_LABELS).sort());
    expect(webLabel({ kind: "operation", source: "purchase_receipt", purchaseOrderNumber: "IO-1001" })).toBe("Inleverans IO-1001");
    expect(webLabel({ kind: "completion", source: "migration", purchaseOrderNumber: null })).toBe("Slutför order (före loggen)");
  });

  it("is the SQL rule for every (kind, source) the log can hold", async () => {
    const w = await world();
    const kinds: MoReportKind[] = ["operation", "completion", "material"];
    const sources: MoReportSource[] = ["terminal", "card", "purchase_receipt", "migration", "auto_close", "stamp_correction", "manual_report"];
    await db.delete(moReports);
    for (const kind of kinds) {
      for (const source of sources) {
        await db.insert(moReports).values({ manufacturingOrderId: w.first.id, kind, source });
      }
    }
    const cookie = await adminCookie();
    const log = await logOf(cookie, "?limit=100");
    expect(log.total).toBe(kinds.length * sources.length);
    for (const row of log.rows) expect(row.type).toBe(moReportType(row.kind, row.source));
  });
});
