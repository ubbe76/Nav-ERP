import { createArticleSchema, createWorkCenterSchema } from "@navet/shared";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { attendanceSessions, db, manufacturingOrders, permissionGroups, stampSessions } from "@navet/db";
import { buildApp } from "../src/app.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { testArticleService, testDocumentPdfService } from "./helpers/services.js";
import { createArticleRepository } from "../src/modules/article/repository/article.repository.js";
import { createArticleService } from "../src/modules/article/service/article.service.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createManufacturingRepository } from "../src/modules/manufacturing/repository/manufacturing.repository.js";
import { createManufacturingService } from "../src/modules/manufacturing/service/manufacturing.service.js";
import { createTimeReportRepository } from "../src/modules/timereport/repository/timereport.repository.js";
import { NotPresentError, createTimeReportService } from "../src/modules/timereport/service/timereport.service.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";
import { parsed } from "./helpers/parsed.js";
import { waitForLockWaiter } from "./helpers/year-end.js";
import { unwiredSalesOrderLinks } from "./helpers/unwired";

// Mobildelen's Stämpla (the user, 2026-12-06): work may be stamped on a phone,
// närvaro never. The phone sends requireAttendance — without an open
// attendance the stamp is refused (409 not-present) instead of clocking the
// employee in (regel 5), and nothing is written: no attendance, no stamp,
// the released order not started. Asked again under the attendance's lock,
// so a Gå hem racing the stamp never leaves work running for someone gone.

const articleService = createArticleService(createArticleRepository(db));
const authRepo = createAuthRepository(db);
const mfgService = createManufacturingService(createManufacturingRepository(db), testDocumentPdfService, testArticleService, unwiredSalesOrderLinks);
const trRepo = createTimeReportRepository(db);
const timeReportService = createTimeReportService(
  trRepo,
  mfgService,
  { isDateLocked: async () => false },
  { log: async () => {} }
);

const TRUNCATE = sql`TRUNCATE absences, absence_types, mo_reports, mo_report_materials, attendance_sessions, stamp_sessions, time_reports, employees, mo_material_consumptions, mo_operations, manufacturing_orders, routing_operations, work_centers, production_groups, bom_components, articles, payroll_periods, audit_log, user_settings, users CASCADE`;
// Only the groups this file creates.
const DELETE_GROUPS = sql`DELETE FROM permission_groups WHERE code LIKE 'MSTP%'`;

beforeEach(async () => {
  await db.execute(TRUNCATE);
  await db.execute(DELETE_GROUPS);
});

afterAll(async () => {
  await db.execute(TRUNCATE);
  await db.execute(DELETE_GROUPS);
});

// A released TO with two operations and an employee who is not present.
async function setup() {
  const user = await authRepo.create({
    email: `mstp-${crypto.randomUUID()}@example.com`,
    passwordHash: "x",
    name: "Verkstad",
    role: "user",
  });
  const parent = await articleService.createArticle(
    parsed(createArticleSchema, { articleNumber: `P-${crypto.randomUUID()}`, name: "Produkt", type: "manufactured", active: true })
  );
  const workCenter = await mfgService.createWorkCenter(parsed(createWorkCenterSchema, { code: "100", name: "Svets", active: true }));
  await mfgService.createRoutingOperation(parent.id, { sequenceNo: 10, workCenterId: workCenter.id, setupTime: 10, runTimePerUnit: 2 });
  await mfgService.createRoutingOperation(parent.id, { sequenceNo: 20, workCenterId: workCenter.id, setupTime: 10, runTimePerUnit: 2 });
  const order = await mfgService.createManufacturingOrder({ articleId: parent.id, quantity: 5 }, user.id);
  const operations = await mfgService.listOperations(order.id);
  const employee = await timeReportService.createEmployee({ employeeNumber: "207", name: "Anna", active: true });
  return { user, order, operations, employee };
}

function gate() {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => (open = resolve));
  return { promise, open };
}
const outcome = (r: PromiseSettledResult<unknown>) => (r.status === "fulfilled" ? "ok" : (r.reason as Error).name);

// Open work that is not paused.
async function running() {
  return db
    .select({ id: stampSessions.id })
    .from(stampSessions)
    .where(sql`${stampSessions.stoppedAt} is null and ${stampSessions.pausedAt} is null`);
}

async function orderStatus(id: string) {
  const [row] = await db.select({ status: manufacturingOrders.status }).from(manufacturingOrders).where(eq(manufacturingOrders.id, id));
  return row!.status;
}

describe("stampIn with requireAttendance (Stämpla on a phone)", () => {
  it("refuses an employee who is not present and writes nothing", async () => {
    const { user, order, operations, employee } = await setup();
    const statusBefore = await orderStatus(order.id);

    await expect(
      timeReportService.stampIn({ employeeId: employee.id, moOperationId: operations[0]!.id, requireAttendance: true }, user.id)
    ).rejects.toBeInstanceOf(NotPresentError);

    expect(await db.select().from(attendanceSessions)).toHaveLength(0);
    expect(await db.select().from(stampSessions)).toHaveLength(0);
    expect(await orderStatus(order.id)).toBe(statusBefore);
  });

  it("stamps a present employee in, without touching the attendance", async () => {
    const { user, operations, employee } = await setup();
    const attendance = await timeReportService.attendanceIn({ employeeId: employee.id }, user.id);

    const stamp = await timeReportService.stampIn(
      { employeeId: employee.id, moOperationId: operations[0]!.id, requireAttendance: true },
      user.id
    );
    expect(stamp.attendanceStarted).toBe(false);
    expect(stamp.stoppedAt).toBeNull();
    const rows = await db.select().from(attendanceSessions);
    expect(rows.map((r) => [r.id, r.stoppedAt])).toEqual([[attendance.id, null]]);
  });

  it("refuses after Gå hem, where the terminal's rule still clocks the employee in", async () => {
    const { user, operations, employee } = await setup();
    const attendance = await timeReportService.attendanceIn({ employeeId: employee.id }, user.id);
    await timeReportService.attendanceOut(attendance.id, user.id);

    await expect(
      timeReportService.stampIn({ employeeId: employee.id, moOperationId: operations[0]!.id, requireAttendance: true }, user.id)
    ).rejects.toBeInstanceOf(NotPresentError);

    // Without the flag: regel 5 as before.
    const stamp = await timeReportService.stampIn({ employeeId: employee.id, moOperationId: operations[0]!.id }, user.id);
    expect(stamp.attendanceStarted).toBe(true);
  });

  // The race the lock is for: a Gå hem and a phone's stamp at the same
  // moment. Whichever commits first, no work stays running (open and not
  // paused) for an employee who is no longer present.
  it("refuses a stamp that waited for an uncommitted Gå hem", async () => {
    const { user, operations, employee } = await setup();
    const attendance = await timeReportService.attendanceIn({ employeeId: employee.id }, user.id);
    const closed = gate();
    const release = gate();
    // Gå hem's own transaction (close the attendance, pause the work), held
    // open before it commits.
    const goHome = trRepo.stopAttendance(attendance.id, employee.id, new Date(), { reasonId: null, note: null }, async () => {
      closed.open();
      await release.promise;
    });
    await closed.promise;
    // The pre-check still sees the committed, open attendance; the locked
    // read then waits for Gå hem and finds it closed.
    const stamp = timeReportService.stampIn(
      { employeeId: employee.id, moOperationId: operations[0]!.id, requireAttendance: true },
      user.id
    );
    // Released even when the wait fails, so the open transaction never hangs the file.
    await waitForLockWaiter().finally(release.open);
    const results = await Promise.allSettled([goHome, stamp]);
    expect(results.map(outcome)).toEqual(["ok", "NotPresentError"]);
    expect(await running()).toEqual([]);
  });

  // The other order, which the lock relies on: a stamp holding the open
  // attendance FOR SHARE (as createStampSession does with lockAttendance)
  // makes Gå hem wait, and Gå hem's pausing — its next statement — then
  // finds the new stamp and pauses it with the rest.
  it("lets a Gå hem that waited for the stamp pause it", async () => {
    const { user, operations, employee } = await setup();
    const attendance = await timeReportService.attendanceIn({ employeeId: employee.id }, user.id);
    const inserted = gate();
    const release = gate();
    const stamp = db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM attendance_sessions WHERE employee_id = ${employee.id} AND stopped_at IS NULL FOR SHARE`);
      await tx.insert(stampSessions).values({ employeeId: employee.id, moOperationId: operations[0]!.id, createdBy: user.id });
      inserted.open();
      await release.promise;
    });
    await inserted.promise;
    const goHome = timeReportService.attendanceOut(attendance.id, user.id);
    await waitForLockWaiter().finally(release.open);
    const results = await Promise.allSettled([stamp, goHome]);
    expect(results.map(outcome)).toEqual(["ok", "ok"]);
    expect(await running()).toEqual([]);
    const [session] = await db.select().from(stampSessions);
    expect(session!.pausedAt).not.toBeNull();
  });
});

describe("POST /stamp-sessions with requireAttendance", () => {
  const app = buildApp();
  const authService = createAuthService(createAuthRepository(db), "unused", createAuditRepository(db));

  afterAll(async () => {
    await app.close();
  });

  async function terminalSession() {
    const [group] = await db
      .insert(permissionGroups)
      .values({ code: `MSTP${crypto.randomUUID().slice(0, 8)}`, name: "Terminal", permissions: ["terminal"] })
      .returning();
    const email = `t-${crypto.randomUUID()}@example.com`;
    await authService.createUser({ email, password: "correcthorse", name: "T", role: "user", permissionGroupId: group!.id });
    const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: "correcthorse" } });
    return `session=${res.cookies.find((c) => c.name === "session")!.value}`;
  }

  it("answers 409 not-present, and 201 once the employee is present", async () => {
    const { user, operations, employee } = await setup();
    const cookie = await terminalSession();
    const payload = { employeeId: employee.id, moOperationId: operations[0]!.id, requireAttendance: true };

    const refused = await app.inject({ method: "POST", url: "/api/v1/stamp-sessions", headers: { cookie }, payload });
    expect([refused.statusCode, refused.json().code]).toEqual([409, "not-present"]);

    await timeReportService.attendanceIn({ employeeId: employee.id }, user.id);
    const ok = await app.inject({ method: "POST", url: "/api/v1/stamp-sessions", headers: { cookie }, payload });
    expect(ok.statusCode).toBe(201);
    expect(ok.json().attendanceStarted).toBe(false);
  });
});
