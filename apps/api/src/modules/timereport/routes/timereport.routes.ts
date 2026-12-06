import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import {
  attendanceInSchema,
  attendanceOutSchema,
  createEmployeeSchema,
  createTimeReportSchema,
  listTimeReportsQuerySchema,
  sessionHistoryQuerySchema,
  satisfiesRule,
  stampInSchema,
  stampOutSchema,
  createAttendanceSessionSchema,
  stampDayQuerySchema,
  workStampSchema,
  operationReportSchema,
  updateAttendanceSessionSchema,
  updateEmployeeSchema,
  updateTimeReportSchema,
} from "@navet/shared";
import type { TimeReportService } from "../service/timereport.service.js";
import {
  AlreadyPresentError,
  NotPresentError,
  AlreadyStampedInError,
  AttendanceOpenFromEarlierDayError,
  AttendanceSessionAlreadyStoppedError,
  AttendanceSessionChangedError,
  AttendanceSessionNotFoundError,
  AttendanceSessionOpenError,
  AttendanceStartInFutureError,
  AttendanceOverlapError,
  DuplicateEmployeeNumberError,
  EmployeeAnonymizedError,
  EmployeeErasureBlockedError,
  EmployeeHasHistoryError,
  EmployeeNotFoundError,
  InactiveEmployeeError,
  InvalidAttendanceIntervalError,
  InvalidStopTimeError,
  InvalidWorkStampIntervalError,
  StampReportMissingError,
  StampSessionChangedError,
  StampSessionOpenError,
  WorkStampSubcontractError,
  StampSessionAlreadyStoppedError,
  StampWorkCenterChangedError,
  StampSessionNotFoundError,
  StopTimeNotAllowedError,
  TimeReportNotFoundError,
  WeekScheduleNotFoundError,
} from "../service/timereport.service.js";
import {
  InvalidStatusTransitionError,
  MOOperationNotFoundError,
  WorkCenterNotFoundError,
} from "../../manufacturing/service/manufacturing.service.js";
import { PayrollPeriodLockedError } from "../../payroll/service/period-lock.js";
import { requireRole } from "../../auth/middleware/auth.middleware.js";
import { ForbiddenError } from "../../auth/middleware/permission.middleware.js";
import { DIRECTORY_READ, MO_READ, PERSONAL, TERMINAL_READ, TERMINAL_WRITE } from "../../auth/middleware/access-rules.js";
import { LocationUnderStockCountError } from "../../stock/service/stock.service.js";
import { materialShortageBody } from "../../manufacturing/service/material-shortage.js";
import {
  ManufacturingOrderNotFoundError,
  MaterialShortageError,
  MoReportAlreadyUndoneError,
  MoReportFromPurchaseReceiptError,
  MoReportNotFoundError,
  MoReportStockMissingError,
  ScrapReasonInvalidError,
  ScrapReasonRequiredError,
} from "../../manufacturing/service/manufacturing.service.js";
import { registerListCsvRoute } from "../../system/routes/csv-export.js";
import { timeReportExportColumns } from "../service/export-columns.js";
import { errorBody } from "../../system/service/error-body.js";
import {
  AtfTransactionMismatchError,
  AttendanceInputRequiredError,
  AttendanceReasonInvalidError,
  attendanceInputRequiredBody,
} from "../service/attendance-deviation.js";

// This module is registered inside app.ts's protected route scope, so
// requireAuth has already run and req.user is guaranteed to be set.
export async function timeReportRoutes(app: FastifyInstance, opts: { service: TimeReportService }) {
  const { service } = opts;

  // The full personnel record (personnummer, wage, address) is for Personal &
  // lön — the personal permission AND admin/supervisor. Everyone else reads
  // /employees/directory.
  app.get("/employees", { config: { access: PERSONAL }, preHandler: requireRole("admin", "supervisor") }, async () =>
    service.listEmployees()
  );

  // Shop-floor view of the personnel register: no personnummer, wage or
  // address. The terminal and the MO card use this; the full record is for
  // Personal (admin/supervisor) only. Kept before /employees/:id.
  app.get("/employees/directory", { config: { access: DIRECTORY_READ } }, async () => service.listEmployeeDirectory());

  app.get<{ Params: { id: string } }>(
    "/employees/:id",
    { config: { access: PERSONAL }, preHandler: requireRole("admin", "supervisor") },
    async (req, reply) => {
      const employee = await service.getEmployee(req.params.id);
      if (!employee) return reply.code(404).send({ error: "Employee not found" });
      return employee;
    }
  );

  // Writes are Personal too: PATCH echoes the full row (personnummer, wage).
  app.post("/employees", { config: { access: PERSONAL }, preHandler: requireRole("admin", "supervisor") }, async (req, reply) => {
    const input = createEmployeeSchema.parse(req.body);
    try {
      return reply.code(201).send(await service.createEmployee(input));
    } catch (err) {
      // A taken employee number was a 500 here (PATCH already mapped it).
      if (err instanceof DuplicateEmployeeNumberError) return reply.code(409).send(errorBody(err));
      throw err;
    }
  });

  app.patch<{ Params: { id: string } }>(
    "/employees/:id",
    { config: { access: PERSONAL }, preHandler: requireRole("admin", "supervisor") },
    async (req, reply) => {
      const input = updateEmployeeSchema.parse(req.body);
      try {
        return await service.updateEmployee(req.params.id, input);
      } catch (err) {
        if (err instanceof EmployeeNotFoundError || err instanceof WeekScheduleNotFoundError) {
          return reply.code(404).send(errorBody(err));
        }
        // An unknown work center in defaultWorkCenterIds is a bad body, not a
        // missing resource at the path.
        if (err instanceof WorkCenterNotFoundError) return reply.code(400).send(errorBody(err));
        if (err instanceof DuplicateEmployeeNumberError) return reply.code(409).send(errorBody(err));
        if (err instanceof EmployeeAnonymizedError) return reply.code(409).send(errorBody(err));
        throw err;
      }
    }
  );

  // Radera eller anonymisera (GDPR, #2) — admin only, on top of Personal:
  // neither can be undone. The preview tells the card which button to show
  // and what blocks it.
  app.get<{ Params: { id: string } }>(
    "/employees/:id/erasure",
    { config: { access: PERSONAL }, preHandler: requireRole("admin") },
    async (req, reply) => {
      const plan = await service.getEmployeeErasure(req.params.id);
      if (!plan) return reply.code(404).send({ error: "Employee not found" });
      return plan;
    }
  );

  const erasureError = (err: unknown, reply: FastifyReply) => {
    if (err instanceof EmployeeNotFoundError) return reply.code(404).send(errorBody(err));
    if (err instanceof EmployeeErasureBlockedError) return reply.code(409).send({ ...errorBody(err), blockers: err.blockers });
    if (err instanceof EmployeeHasHistoryError || err instanceof EmployeeAnonymizedError) {
      return reply.code(409).send(errorBody(err));
    }
    throw err;
  };

  app.delete<{ Params: { id: string } }>(
    "/employees/:id",
    { config: { access: PERSONAL }, preHandler: requireRole("admin") },
    async (req, reply) => {
      try {
        await service.deleteEmployee(req.params.id, req.user!.id);
        return reply.code(204).send();
      } catch (err) {
        return erasureError(err, reply);
      }
    }
  );

  app.post<{ Params: { id: string } }>(
    "/employees/:id/anonymize",
    { config: { access: PERSONAL }, preHandler: requireRole("admin") },
    async (req, reply) => {
      try {
        return await service.anonymizeEmployee(req.params.id, req.user!.id);
      } catch (err) {
        return erasureError(err, reply);
      }
    }
  );

  app.get("/time-reports", async (req) => service.listTimeReports(listTimeReportsQuerySchema.parse(req.query)));

  registerListCsvRoute(app, {
    path: "/time-reports/csv",
    querySchema: listTimeReportsQuerySchema,
    filenameBase: "tidrapporter",
    columns: timeReportExportColumns,
    fetch: (query) => service.listTimeReports(query),
  });

  app.post("/time-reports", async (req, reply) => {
    const input = createTimeReportSchema.parse(req.body);
    try {
      const report = await service.createTimeReport(input, req.user!.id);
      return reply.code(201).send(report);
    } catch (err) {
      if (err instanceof PayrollPeriodLockedError || err instanceof InvalidStatusTransitionError) {
        return reply.code(409).send(errorBody(err));
      }
      // Unknown references in the body — a bad request, not a missing
      // resource at the path (and no longer the FK violation's 500).
      if (err instanceof EmployeeNotFoundError || err instanceof MOOperationNotFoundError) {
        return reply.code(400).send(errorBody(err));
      }
      throw err;
    }
  });

  // Rapportera (Tillverkning → Rapportera, 2026-11-24): an operation's time
  // and quantities in one go (see createOperationReport). The module's write
  // rule (tillverkning), as a manual time report. The report's refusals are
  // Stämplingar's, except that the employee and operation are in the body —
  // unknown ones are a bad request, as on POST /time-reports.
  app.post("/operation-reports", async (req, reply) => {
    const input = operationReportSchema.parse(req.body);
    try {
      return reply.code(201).send(await service.createOperationReport(input, req.user!.id));
    } catch (err) {
      if (err instanceof EmployeeNotFoundError || err instanceof MOOperationNotFoundError || err instanceof ManufacturingOrderNotFoundError) {
        return reply.code(400).send(errorBody(err));
      }
      return workStampError(reply, err);
    }
  });

  app.get<{ Params: { id: string } }>("/manufacturing-orders/:id/time-reports", { config: { access: MO_READ } }, async (req) => {
    return service.listTimeReportsByManufacturingOrder(req.params.id);
  });

  // Stämplingar — the stamp terminal's endpoints. ?open=true is the
  // terminal's and Pågående arbete's list (an array, bounded by who is at
  // work); without it the history in the list pattern ({ rows, total },
  // search/limit/offset) — it used to return every stamp ever made.
  app.get<{ Querystring: { open?: string; employeeId?: string } }>(
    "/stamp-sessions",
    { config: { access: TERMINAL_READ } },
    async (req) => {
      const role = req.user!.role;
      const includeAbsence = role === "admin" || role === "supervisor";
      if (req.query.open === "true") {
        const employeeId = z.string().uuid().optional().parse(req.query.employeeId);
        return service.listStampSessions(true, { employeeId, includeAbsence });
      }
      const { open: _open, ...query } = req.query;
      return service.pageStampSessions(sessionHistoryQuerySchema.parse(query), { includeAbsence });
    }
  );

  app.post("/stamp-sessions", { config: { access: TERMINAL_WRITE, terminalPinEmployee: "body.employeeId" } }, async (req, reply) => {
    const input = stampInSchema.parse(req.body);
    try {
      const session = await service.stampIn(input, req.user!.id);
      return reply.code(201).send(session);
    } catch (err) {
      if (err instanceof EmployeeNotFoundError || err instanceof MOOperationNotFoundError) {
        return reply.code(404).send(errorBody(err));
      }
      if (
        err instanceof InactiveEmployeeError ||
        err instanceof AlreadyStampedInError ||
        err instanceof InvalidStatusTransitionError ||
        err instanceof StampWorkCenterChangedError ||
        err instanceof NotPresentError
      ) {
        return reply.code(409).send(errorBody(err));
      }
      // Regel 5 can open the attendance, so it can need a sen ankomst reason.
      if (err instanceof AttendanceInputRequiredError) return reply.code(409).send(attendanceInputRequiredBody(err));
      if (err instanceof AttendanceReasonInvalidError) return reply.code(400).send(errorBody(err));
      throw err;
    }
  });

  app.post<{ Params: { id: string } }>("/stamp-sessions/:id/stop", { config: { access: TERMINAL_WRITE, terminalPinEmployee: "stampSession" } }, async (req, reply) => {
    const input = stampOutSchema.parse(req.body ?? {});
    // Regel 6: only a supervisor on Pågående arbete may say when the stint
    // ended — the terminal (shop-floor profile) always stops it now.
    if (input.stoppedAt !== undefined && req.user!.role !== "admin" && req.user!.role !== "supervisor") {
      return reply.code(403).send(errorBody(new StopTimeNotAllowedError()));
    }
    try {
      return await service.stampOut(req.params.id, input, req.user!.id);
    } catch (err) {
      if (err instanceof StampSessionNotFoundError) return reply.code(404).send(errorBody(err));
      if (err instanceof InvalidStopTimeError) return reply.code(400).send(errorBody(err));
      if (err instanceof PayrollPeriodLockedError) return reply.code(409).send(errorBody(err));
      if (err instanceof StampSessionAlreadyStoppedError || err instanceof InvalidStatusTransitionError) {
        return reply.code(409).send(errorBody(err));
      }
      if (err instanceof LocationUnderStockCountError) return reply.code(409).send(errorBody(err));
      // Materialbrist: refused before anything was written — the session is
      // still open and no time report exists.
      if (err instanceof MaterialShortageError) return reply.code(409).send(materialShortageBody(err));
      // Kassationsorsaken: refused in the same preflight, nothing written.
      if (err instanceof ScrapReasonRequiredError || err instanceof ScrapReasonInvalidError) return reply.code(400).send(errorBody(err));
      throw err;
    }
  });

  // --- Stämplingar (Personal & lön, 2026-11-22) ---------------------------
  // One employee's day — attendance, absence and work stamps — corrected in
  // one place. Personal & lön AND admin/supervisor, as the attestation's
  // corrections. A work stamp's correction can undo and redo its report, so
  // the report's and the undo's refusals come back here too.
  const STAMP_CORRECTION = { config: { access: PERSONAL }, preHandler: requireRole("admin", "supervisor") };
  function workStampError(reply: FastifyReply, err: unknown) {
    if (
      err instanceof StampSessionNotFoundError ||
      err instanceof EmployeeNotFoundError ||
      err instanceof MOOperationNotFoundError ||
      err instanceof ManufacturingOrderNotFoundError
    ) {
      return reply.code(404).send(errorBody(err));
    }
    if (err instanceof InvalidWorkStampIntervalError || err instanceof ScrapReasonRequiredError || err instanceof ScrapReasonInvalidError) {
      return reply.code(400).send(errorBody(err));
    }
    if (err instanceof MaterialShortageError) return reply.code(409).send(materialShortageBody(err));
    if (
      err instanceof StampSessionOpenError ||
      err instanceof StampSessionChangedError ||
      err instanceof StampReportMissingError ||
      err instanceof WorkStampSubcontractError ||
      err instanceof PayrollPeriodLockedError ||
      err instanceof InvalidStatusTransitionError ||
      err instanceof LocationUnderStockCountError ||
      err instanceof MoReportStockMissingError ||
      err instanceof MoReportFromPurchaseReceiptError
    ) {
      return reply.code(409).send(errorBody(err));
    }
    // The stamp's report undone or gone between the read and the undo: the
    // stamp changed underneath the correction.
    if (err instanceof MoReportAlreadyUndoneError || err instanceof MoReportNotFoundError) {
      return reply.code(409).send(errorBody(new StampSessionChangedError()));
    }
    throw err;
  }

  app.get<{ Params: { id: string } }>("/employees/:id/stamp-day", STAMP_CORRECTION, async (req, reply) => {
    const { date } = stampDayQuerySchema.parse(req.query);
    try {
      return await service.getStampDay(req.params.id, date);
    } catch (err) {
      if (err instanceof EmployeeNotFoundError) return reply.code(404).send(errorBody(err));
      throw err;
    }
  });

  app.post<{ Params: { id: string } }>("/employees/:id/stamp-sessions", STAMP_CORRECTION, async (req, reply) => {
    const input = workStampSchema.parse(req.body);
    try {
      return reply.code(201).send(await service.createWorkStamp(req.params.id, input, req.user!.id));
    } catch (err) {
      return workStampError(reply, err);
    }
  });

  app.patch<{ Params: { id: string } }>("/stamp-sessions/:id", STAMP_CORRECTION, async (req, reply) => {
    const input = workStampSchema.parse(req.body);
    try {
      return await service.correctWorkStamp(req.params.id, input, req.user!.id);
    } catch (err) {
      return workStampError(reply, err);
    }
  });

  app.delete<{ Params: { id: string } }>("/stamp-sessions/:id", STAMP_CORRECTION, async (req, reply) => {
    try {
      await service.deleteWorkStamp(req.params.id, req.user!.id);
      return reply.code(204).send(null);
    } catch (err) {
      return workStampError(reply, err);
    }
  });

  app.post<{ Params: { id: string } }>("/employees/:id/attendance-sessions", STAMP_CORRECTION, async (req, reply) => {
    const input = createAttendanceSessionSchema.parse(req.body);
    try {
      return reply.code(201).send(await service.createAttendanceSession(req.params.id, input, req.user!.id));
    } catch (err) {
      if (err instanceof EmployeeNotFoundError) return reply.code(404).send(errorBody(err));
      if (err instanceof InvalidAttendanceIntervalError || err instanceof AttendanceReasonInvalidError) {
        return reply.code(400).send(errorBody(err));
      }
      if (err instanceof AttendanceOverlapError || err instanceof PayrollPeriodLockedError) {
        return reply.code(409).send(errorBody(err));
      }
      throw err;
    }
  });

  // Närvarostämpling (kom/gå) — the terminal's attendance endpoints.
  // The terminal and Pågående arbete read who is present now (?open=true).
  // The full history is every employee's attendance through the years and
  // the reasons for coming late or leaving early are personal data: both are
  // Personal & lön's (admin passes), so without it the history is refused
  // and the four reason fields are left out of the open list.
  app.get<{ Querystring: { open?: string } }>("/attendance-sessions", { config: { access: TERMINAL_READ } }, async (req, reply) => {
    const onlyOpen = req.query.open === "true";
    const personal = satisfiesRule(req.user!, PERSONAL);
    if (!onlyOpen && !personal) return reply.code(403).send(errorBody(new ForbiddenError()));
    // The history in the list pattern (Personal & lön only, reasons included).
    if (!onlyOpen) {
      const { open: _open, ...query } = req.query as Record<string, unknown>;
      return service.pageAttendanceSessions(sessionHistoryQuerySchema.parse(query));
    }
    const sessions = await service.listAttendanceSessions(true);
    if (personal) return sessions;
    return sessions.map(({ startReasonId: _a, startNote: _b, stopReasonId: _c, stopNote: _d, ...rest }) => rest);
  });

  app.post("/attendance-sessions", { config: { access: TERMINAL_WRITE, terminalPinEmployee: "body.employeeId" } }, async (req, reply) => {
    const input = attendanceInSchema.parse(req.body);
    try {
      const session = await service.attendanceIn(input, req.user!.id);
      return reply.code(201).send(session);
    } catch (err) {
      if (err instanceof EmployeeNotFoundError) return reply.code(404).send(errorBody(err));
      if (err instanceof InactiveEmployeeError || err instanceof AlreadyPresentError) {
        return reply.code(409).send(errorBody(err));
      }
      if (err instanceof AttendanceOpenFromEarlierDayError) {
        return reply
          .code(409)
          .send({ ...errorBody(err), attendanceSessionId: err.attendanceSessionId, startedAt: err.startedAt.toISOString() });
      }
      if (err instanceof InvalidAttendanceIntervalError) return reply.code(400).send(errorBody(err));
      if (err instanceof PayrollPeriodLockedError) return reply.code(409).send(errorBody(err));
      if (err instanceof AttendanceInputRequiredError) return reply.code(409).send(attendanceInputRequiredBody(err));
      if (err instanceof AttendanceReasonInvalidError) return reply.code(400).send(errorBody(err));
      throw err;
    }
  });

  // Gå hem. The body is optional (older terminals send none): an early
  // departure's reason, the day's overtime choice, Ta ut ATF's withdrawal.
  app.post<{ Params: { id: string } }>("/attendance-sessions/:id/stop", { config: { access: TERMINAL_WRITE, terminalPinEmployee: "attendanceSession" } }, async (req, reply) => {
    const input = attendanceOutSchema.parse(req.body ?? {});
    try {
      return await service.attendanceOut(req.params.id, req.user!.id, input);
    } catch (err) {
      if (err instanceof AttendanceSessionNotFoundError) return reply.code(404).send(errorBody(err));
      if (err instanceof AttendanceSessionAlreadyStoppedError || err instanceof InvalidStatusTransitionError) {
        return reply.code(409).send(errorBody(err));
      }
      if (err instanceof AttendanceInputRequiredError) return reply.code(409).send(attendanceInputRequiredBody(err));
      if (err instanceof AttendanceReasonInvalidError || err instanceof AtfTransactionMismatchError) {
        return reply.code(400).send(errorBody(err));
      }
      throw err;
    }
  });

  // Supervised corrections — attestation depends on these to fix stray
  // stamps before a period is locked, so both routes are Personal & lön AND
  // admin/supervisor, like the attestation itself.
  app.patch<{ Params: { id: string } }>(
    "/attendance-sessions/:id",
    { config: { access: PERSONAL }, preHandler: requireRole("admin", "supervisor") },
    async (req, reply) => {
      const input = updateAttendanceSessionSchema.parse(req.body);
      try {
        return await service.updateAttendanceSession(req.params.id, input, req.user!.id);
      } catch (err) {
        if (err instanceof AttendanceSessionNotFoundError) return reply.code(404).send(errorBody(err));
        if (
          err instanceof InvalidAttendanceIntervalError ||
          err instanceof AttendanceStartInFutureError ||
          err instanceof AttendanceReasonInvalidError
        ) {
          return reply.code(400).send(errorBody(err));
        }
        if (
          err instanceof AlreadyPresentError ||
          err instanceof PayrollPeriodLockedError ||
          err instanceof AttendanceSessionChangedError
        ) {
          return reply.code(409).send(errorBody(err));
        }
        throw err;
      }
    }
  );

  app.delete<{ Params: { id: string } }>(
    "/attendance-sessions/:id",
    { config: { access: PERSONAL }, preHandler: requireRole("admin", "supervisor") },
    async (req, reply) => {
      try {
        await service.deleteAttendanceSession(req.params.id, req.user!.id);
        return reply.code(204).send(null);
      } catch (err) {
        if (err instanceof AttendanceSessionNotFoundError) return reply.code(404).send(errorBody(err));
        if (err instanceof PayrollPeriodLockedError || err instanceof AttendanceSessionOpenError) {
          return reply.code(409).send(errorBody(err));
        }
        throw err;
      }
    }
  );

  app.patch<{ Params: { id: string } }>(
    "/time-reports/:id",
    { preHandler: requireRole("admin", "supervisor") },
    async (req, reply) => {
      const input = updateTimeReportSchema.parse(req.body);
      try {
        return await service.updateTimeReport(req.params.id, input, req.user!.id);
      } catch (err) {
        if (err instanceof TimeReportNotFoundError) return reply.code(404).send(errorBody(err));
        if (err instanceof PayrollPeriodLockedError) return reply.code(409).send(errorBody(err));
        throw err;
      }
    }
  );

  app.delete<{ Params: { id: string } }>(
    "/time-reports/:id",
    { preHandler: requireRole("admin", "supervisor") },
    async (req, reply) => {
      try {
        await service.deleteTimeReport(req.params.id, req.user!.id);
        return reply.code(204).send(null);
      } catch (err) {
        if (err instanceof TimeReportNotFoundError) return reply.code(404).send(errorBody(err));
        if (err instanceof PayrollPeriodLockedError) return reply.code(409).send(errorBody(err));
        throw err;
      }
    }
  );
}
