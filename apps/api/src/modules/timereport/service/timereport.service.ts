import type {
  AttendanceInInput,
  AttendanceOutInput,
  AttendanceReasonInput,
  OvertimeDisposition,
  CreateEmployeeInput,
  CreateTimeReportInput,
  ListQuery,
  ListTimeReportsQuery,
  SessionHistoryQuery,
  StampInInput,
  StampOutInput,
  UpdateAttendanceSessionInput,
  UpdateEmployeeInput,
  UpdateTimeReportInput,
  WorkStampInput,
  CreateAttendanceSessionInput,
  OperationReportInput,
} from "@navet/shared";
import type { Tx } from "@navet/db";
import type { StampReason, StampTargetState, TimeReportRepository } from "../repository/timereport.repository.js";
import { ONE_OPEN_ATTENDANCE, ONE_OPEN_STAMP } from "../repository/timereport.repository.js";
import { effectiveStopTime, localDateOf, stampedHours } from "../repository/stamp-close.js";
import {
  deleteStampInTx,
  insertClosedStampInTx,
  insertTimeReportInTx,
  rewriteStampInTx,
  type StampExpected,
} from "../repository/stamp-correction.js";
import { addDays, stockholmInstant } from "../../system/service/delivery-days.js";
import type { ManufacturingService } from "../../manufacturing/service/manufacturing.service.js";
import {
  InvalidStatusTransitionError,
  MOOperationNotFoundError,
  WorkCenterNotFoundError,
} from "../../manufacturing/service/manufacturing.service.js";
// Leaf file in the payroll module — no import cycle (see period-lock.ts).
import { PayrollPeriodLockedError, type PeriodLockChecker } from "../../payroll/service/period-lock.js";
import type { AuditWriter } from "../../system/repository/audit.repository.js";
import { erasurePlan, type ErasureBlocker } from "./employee-erasure-plan.js";
import { isForeignKeyViolation, isUniqueViolation } from "../../system/service/db-errors.js";
import {
  AtfTransactionMismatchError,
  AttendanceInputRequiredError,
  AttendanceReasonInvalidError,
  assessArrival,
  assessDeparture,
  scheduledWindow,
  type DeviationDaySchedule,
  type OvertimeQuestion,
} from "./attendance-deviation.js";

// The order statuses a manual time report may be written on — those the
// rapportering accepts (manufacturing.repository.ts: released, in progress,
// and done for efterrapportering på Klar).
const TIME_REPORTABLE_ORDER_STATUSES: ReadonlySet<string> = new Set(["released", "in_progress", "done"]);

export class EmployeeNotFoundError extends Error {
  constructor(id: string) {
    super(`Employee ${id} not found`);
    this.name = "EmployeeNotFoundError";
  }
}

// GDPR (#2): something still in play blocks Radera/Anonymisera — the
// employee is active, has an open session, or has time in an unlocked
// payroll month. 409 employee-erasure-blocked, with the blockers.
export class EmployeeErasureBlockedError extends Error {
  constructor(public blockers: ErasureBlocker[]) {
    super(`Employee cannot be erased yet: ${blockers.map((b) => b.code).join(", ")}`);
    this.name = "EmployeeErasureBlockedError";
  }
}

// Radera is only for an employee who never stamped or got paid; one with
// history is anonymized instead. 409 employee-has-history.
export class EmployeeHasHistoryError extends Error {
  constructor(id: string) {
    super(`Employee ${id} has time or payroll history and can only be anonymized`);
    this.name = "EmployeeHasHistoryError";
  }
}

// An anonymized employee is frozen. 409 employee-anonymized — the same code
// the guard triggers (SQLSTATE NV002) map to.
export class EmployeeAnonymizedError extends Error {
  constructor(id: string) {
    super(`Employee ${id} is anonymized and cannot change`);
    this.name = "EmployeeAnonymizedError";
  }
}

export class InactiveEmployeeError extends Error {
  constructor() {
    super("Employee is inactive and cannot stamp in");
    this.name = "InactiveEmployeeError";
  }
}

export class AlreadyStampedInError extends Error {
  constructor() {
    super("Employee already has an open stamp session on this operation");
    this.name = "AlreadyStampedInError";
  }
}

export class StampSessionNotFoundError extends Error {
  constructor(id: string) {
    super(`Stamp session ${id} not found`);
    this.name = "StampSessionNotFoundError";
  }
}

export class StampSessionAlreadyStoppedError extends Error {
  constructor() {
    super("Stamp session is already stopped");
    this.name = "StampSessionAlreadyStoppedError";
  }
}

export class DuplicateEmployeeNumberError extends Error {
  constructor(employeeNumber: string) {
    super(`An employee with number "${employeeNumber}" already exists`);
    this.name = "DuplicateEmployeeNumberError";
  }
}

export class AlreadyPresentError extends Error {
  constructor() {
    super("Employee is already clocked in as present");
    this.name = "AlreadyPresentError";
  }
}

// Mobildelen's Stämpla (stampIn with requireAttendance): the employee is not
// clocked in as present, and a phone never stamps närvaro.
export class NotPresentError extends Error {
  constructor() {
    super("Employee is not clocked in as present");
    this.name = "NotPresentError";
  }
}

// Regel 8: the terminal asks when the employee went home before it opens
// today's attendance (attendanceIn with forgottenStoppedAt).
export class AttendanceOpenFromEarlierDayError extends Error {
  constructor(
    readonly attendanceSessionId: string,
    readonly startedAt: Date
  ) {
    super("The employee's attendance has been open since an earlier day — say when they went home");
    this.name = "AttendanceOpenFromEarlierDayError";
  }
}

export class AttendanceSessionNotFoundError extends Error {
  constructor(id: string) {
    super(`Attendance session ${id} not found`);
    this.name = "AttendanceSessionNotFoundError";
  }
}

export class AttendanceSessionAlreadyStoppedError extends Error {
  constructor() {
    super("Attendance session is already stopped");
    this.name = "AttendanceSessionAlreadyStoppedError";
  }
}

// A supervisor's correction lost the race against a stamp (typically Gå hem
// at the terminal) that changed the session's stop time after it was read —
// nothing is written; the correction is made again on the fresh session.
export class AttendanceSessionChangedError extends Error {
  constructor(id: string) {
    super(`Attendance session ${id} was changed while it was being corrected`);
    this.name = "AttendanceSessionChangedError";
  }
}

export class InvalidAttendanceIntervalError extends Error {
  constructor() {
    super("Stopped time must be after started time");
    this.name = "InvalidAttendanceIntervalError";
  }
}

// A corrected start time in the future: Gå hem on that (open) attendance
// would then stop it before it started.
export class AttendanceStartInFutureError extends Error {
  constructor() {
    super("The start time cannot lie in the future");
    this.name = "AttendanceStartInFutureError";
  }
}

// Deleting an attendance that is still open would leave the employee's work
// stamps running with nothing to pause them — set a stop time first (which
// pauses them), then delete.
export class AttendanceSessionOpenError extends Error {
  constructor() {
    super("The attendance is still open — set a stop time before deleting it");
    this.name = "AttendanceSessionOpenError";
  }
}

export class InvalidStopTimeError extends Error {
  constructor() {
    super("Stop time must be after the stamp's start and not in the future");
    this.name = "InvalidStopTimeError";
  }
}

export class StopTimeNotAllowedError extends Error {
  constructor() {
    super("Only a supervisor or admin can set the stop time");
    this.name = "StopTimeNotAllowedError";
  }
}

// Terminalens gamla lista (#15): the instämpling named the station the
// terminal listed the operation on, and the operation has since been
// switched to another resource (Byt resurs). 409; the web asks to reload.
export class StampWorkCenterChangedError extends Error {
  constructor() {
    super("The operation has been moved to another resource since the list was loaded");
    this.name = "StampWorkCenterChangedError";
  }
}

// Stämplingar (Personal & lön): a work stamp that is still going (or
// paused) is stamped out under Pågående arbete, not corrected here.
export class StampSessionOpenError extends Error {
  constructor() {
    super("The work stamp is still open — stamp it out under Pågående arbete first");
    this.name = "StampSessionOpenError";
  }
}

// Start before stop, stop not in the future, the pause shorter than the stint.
export class InvalidWorkStampIntervalError extends Error {
  constructor() {
    super("The stop time must be after the start, not in the future, and the pause shorter than the stint");
    this.name = "InvalidWorkStampIntervalError";
  }
}

// The stamp changed between the read and the write (another correction, or
// its report undone on the TO card) — nothing is written.
export class StampSessionChangedError extends Error {
  constructor() {
    super("The work stamp was changed while it was being corrected");
    this.name = "StampSessionChangedError";
  }
}

// A stamp from before the report log (0117): its quantities sit in the
// operation's migration row, so only its times can be corrected here.
export class StampReportMissingError extends Error {
  constructor() {
    super("The stamp was reported before the report log — correct its quantities on the manufacturing order");
    this.name = "StampReportMissingError";
  }
}

// A lego operation is reported through its purchase order's receipt.
export class WorkStampSubcontractError extends Error {
  constructor() {
    super("A subcontract operation is reported on its purchase order, not stamped");
    this.name = "WorkStampSubcontractError";
  }
}

// An attendance registered afterwards overlapping another of the employee's.
export class AttendanceOverlapError extends Error {
  constructor() {
    super("The attendance overlaps another attendance of the employee");
    this.name = "AttendanceOverlapError";
  }
}

export class TimeReportNotFoundError extends Error {
  constructor(id: string) {
    super(`Time report ${id} not found`);
    this.name = "TimeReportNotFoundError";
  }
}

// Lives here rather than in schedule.service.ts so the import direction stays
// one-way (schedule.service imports from this file, never the reverse) — the
// employee PATCH below needs it for defaultWeekScheduleId validation.
export class WeekScheduleNotFoundError extends Error {
  constructor(id: string) {
    super(`Week schedule ${id} not found`);
    this.name = "WeekScheduleNotFoundError";
  }
}

// The day's overtime choice, written inside Gå hem's own transaction — the
// payroll repository's upsertOvertimeDispositionInTx (Db | Tx).
export interface OvertimeDispositionWriter {
  upsert(tx: Tx, employeeId: string, date: string, disposition: OvertimeDisposition, createdBy: string): Promise<{ id: string }>;
}

// Närvaroavvikelser: what the attendance stamps need to ask for a reason and
// an overtime choice. Optional — without it nothing is checked or asked
// (the fixtures and older callers keep today's behaviour). Wired in app.ts:
// settings = systemService, calendar = scheduleService, previewDay =
// payrollService.previewDay, dispositionWriter = the payroll repository.
export interface AttendanceDeviationDeps {
  settings: {
    getSettings(): Promise<{
      attendanceReasonRequired: boolean;
      attendanceReasonToleranceMinutes: number;
      terminalOvertimeChoice: boolean;
    }>;
  };
  calendar: {
    resolveEmployeeCalendar(
      employeeId: string,
      from: string,
      to: string
    ): Promise<{ date: string; daySchedule: DeviationDaySchedule | null }[]>;
  };
  // The payroll day as it would be with the open attendance closed at
  // `closeOpenAt` — lönens egen computeEmployeeDay, nothing written.
  previewDay(
    employeeId: string,
    date: string,
    opts: { closeOpenAt: Date }
  ): Promise<{ overtimeMinutes: number; overtimeOffScheduleMinutes: number; overtimeDisposition: OvertimeDisposition }>;
  dispositionWriter: OvertimeDispositionWriter;
  // Test seam (like the planning service's `today`): the instant attendance
  // stamps happen at. Defaults to the wall clock.
  now?: () => Date;
  // Where a failing deviation check is reported (app.log in app.ts;
  // console.error when left out). The check never fails a stamp.
  log?: (msg: string, extra?: Record<string, unknown>) => void;
}

const toStampReason = (reason: AttendanceReasonInput | undefined): StampReason =>
  reason ? { reasonId: reason.reasonId, note: reason.note ? reason.note : null } : { reasonId: null, note: null };

export function createTimeReportService(
  repo: TimeReportRepository,
  manufacturing: ManufacturingService,
  periodLocks: PeriodLockChecker,
  audit: AuditWriter,
  deviations?: AttendanceDeviationDeps
) {
  const clock = deviations?.now ?? (() => new Date());

  // A reason must exist and be active to be chosen at the terminal
  // (inactive ones stay on old sessions as history).
  async function assertActiveReason(reasonId: string) {
    const reason = await repo.findAttendanceDeviationReason(reasonId);
    if (!reason || !reason.active) throw new AttendanceReasonInvalidError(reasonId);
  }

  // Stämplingar: the stamp's instants, pause and hours (stampedHours, the one
  // implementation) and the time report's day (the stop's Stockholm day, as
  // a stamp-out). An unchanged pause keeps the stored seconds exactly — the
  // form shows whole minutes.
  function workStampTimes(input: WorkStampInput, session: { pausedSeconds: string } | null) {
    const startedAt = new Date(input.startedAt);
    const stoppedAt = new Date(input.stoppedAt);
    const stored = session ? Number(session.pausedSeconds) : null;
    const pausedSeconds = stored !== null && Math.round(stored / 60) === input.pauseMinutes ? stored : input.pauseMinutes * 60;
    if (
      stoppedAt <= startedAt ||
      stoppedAt.getTime() > Date.now() + 60_000 ||
      pausedSeconds * 1000 >= stoppedAt.getTime() - startedAt.getTime()
    ) {
      throw new InvalidWorkStampIntervalError();
    }
    const hours = stampedHours({ startedAt, pausedAt: null, pausedSeconds: String(pausedSeconds) }, stoppedAt);
    return { startedAt, stoppedAt, pausedSeconds, hours, date: localDateOf(stoppedAt) };
  }

  function stampReport(input: WorkStampInput, employeeId: string) {
    return {
      operationId: input.moOperationId,
      quantityOk: input.quantityOk,
      quantityScrapped: input.quantityScrapped,
      scrapReason: input.scrapReason,
      scrapReasonId: input.scrapReasonId,
      markDone: input.markOperationDone,
      employeeId,
      allowMaterialShortage: input.allowMaterialShortage,
    };
  }

  // The operation a stamp goes on: it exists and is not a lego operation
  // (reported on its IO). The order's status is checked in the report's
  // transaction (InvalidStatusTransitionError, as a manual time report).
  async function assertStampTarget(moOperationId: string) {
    const target = await repo.findStampTarget(moOperationId);
    if (!target) throw new MOOperationNotFoundError(moOperationId);
    if (target.workCenterType === "subcontract") throw new WorkStampSubcontractError();
  }

  // Radera (no history) or Anonymisera (history), decided again inside the
  // repository's transaction with the employee row locked. The log names the
  // employee number only — never the name.
  async function erase(id: string, wanted: "delete" | "anonymize", userId: string) {
    const result = await repo.eraseEmployee(id, (employee, facts) => {
      const plan = erasurePlan(employee, facts);
      if (plan.action === "anonymized") throw new EmployeeAnonymizedError(id);
      if (wanted === "delete" && plan.action === "anonymize") throw new EmployeeHasHistoryError(id);
      if (plan.blockers.length > 0) throw new EmployeeErasureBlockedError(plan.blockers);
      return wanted;
    });
    if (!result) throw new EmployeeNotFoundError(id);
    await audit.log({
      entityType: "employee",
      entityId: id,
      action: result.action === "delete" ? "deleted" : "anonymized",
      detail: { employeeNumber: result.employee.employeeNumber, auditEntriesScrubbed: result.auditEntriesScrubbed },
      userId,
    });
    return { action: result.action };
  }

  async function scheduleOn(employeeId: string, date: string) {
    const [day] = await deviations!.calendar.resolveEmployeeCalendar(employeeId, date, date);
    return day?.daySchedule ?? null;
  }

  // A stamp must never fail because the deviation check did: a failing
  // lookup (schedule, payroll preview, settings) is logged and the question
  // is skipped — the attestation still shows the deviation afterwards.
  async function deviationCheck<T>(what: string, employeeId: string, fallback: T, check: () => Promise<T>): Promise<T> {
    try {
      return await check();
    } catch (err) {
      const extra = { employeeId, err: err instanceof Error ? { name: err.name, message: err.message } : String(err) };
      if (deviations?.log) deviations.log(`Närvaroavvikelser: ${what} failed — question skipped`, extra);
      else console.error(`Närvaroavvikelser: ${what} failed — question skipped`, extra);
      return fallback;
    }
  }

  // Sen ankomst: asked before anything is written. Only with the setting on,
  // no reason sent, an open payroll period, and only when this attendance
  // becomes the day's first presence in the schedule window (payroll's
  // rule — assessArrival). `closing` is the forgotten attendance that
  // closeForgottenAndBegin closes at `stop` in the same transaction: it is
  // judged with that stop time instead of as still open.
  async function assertArrivalReason(
    employeeId: string,
    at: Date,
    reason: AttendanceReasonInput | undefined,
    closing?: { id: string; startedAt: Date; stop: Date }
  ) {
    if (!deviations || reason) return;
    const date = localDateOf(at);
    const late = await deviationCheck("sen ankomst", employeeId, null, async () => {
      const settings = await deviations.settings.getSettings();
      if (!settings.attendanceReasonRequired) return null;
      if (await periodLocks.isDateLocked(date)) return null;
      const schedule = await scheduleOn(employeeId, date);
      const window = scheduledWindow(date, schedule);
      if (!window || at.getTime() >= window.end) return null;
      const from = new Date(window.start);
      const to = new Date(window.end);
      const earlierPresenceInWindow =
        (closing !== undefined && closing.startedAt < to && closing.stop > from) ||
        (await repo.hasAttendanceInWindow(employeeId, from, to, closing?.id));
      return assessArrival({ date, schedule, at, earlierPresenceInWindow, settings });
    });
    if (late?.requiresReason) {
      throw new AttendanceInputRequiredError({ kind: late.kind, minutes: late.minutes, scheduledTime: late.scheduledTime }, null);
    }
  }

  // Regel 5 shares this with attendanceIn: resume work paused by the
  // previous Gå hem, then open the attendance (with its sen ankomst reason).
  // A clock-in that lost the race to a simultaneous one (double tap, two
  // terminals) fails on the one-open-attendance index: the employee IS
  // present, opened by the other request.
  async function beginAttendance(employeeId: string, createdBy: string, at: Date, reason?: AttendanceReasonInput) {
    try {
      return await repo.beginAttendance(employeeId, createdBy, toStampReason(reason), at);
    } catch (err) {
      if (isUniqueViolation(err, ONE_OPEN_ATTENDANCE)) throw new AlreadyPresentError();
      throw err;
    }
  }

  // Stämpla ut: closes the session, materializes the time report and
  // reports the stint's quantities on the operation. (Going home no longer
  // comes through here — attendanceOut pauses open work stamps instead.)
  async function doStampOut(sessionId: string, input: StampOutInput, createdBy: string) {
    const session = await repo.findStampSessionById(sessionId);
    if (!session) throw new StampSessionNotFoundError(sessionId);
    if (session.stoppedAt) throw new StampSessionAlreadyStoppedError();

    // Regel 6: a supervisor can say when the stint actually ended. Without
    // one the stint ends now — or, paused (gone home and never back), when
    // the pause began: effectiveStopTime, the automatic stamp-out's rule, so
    // yesterday's work stamped out today lands on yesterday (PIA and the
    // efterkalkyl price the time per work day). Like the automatic stamp-out,
    // a pause day inside a locked payroll period dates the report today: an
    // old paused stamp must never be impossible to stamp out. A stop time
    // equal to the pause's start is that same default, not a time of the
    // supervisor's own (an older Pågående arbete sent the untouched Sluttid
    // as pausedAt): it takes the same road, today's reserve included.
    const now = new Date();
    const ownStop =
      input.stoppedAt !== undefined &&
      !(session.pausedAt && new Date(input.stoppedAt).getTime() === session.pausedAt.getTime());
    const stoppedAt = ownStop ? new Date(input.stoppedAt!) : effectiveStopTime(session, now);
    let reportDate = localDateOf(stoppedAt);
    if (ownStop) {
      // One minute of slack for clock skew between browser and server.
      if (stoppedAt <= session.startedAt || stoppedAt.getTime() > now.getTime() + 60_000) {
        throw new InvalidStopTimeError();
      }
      if (await periodLocks.isDateLocked(reportDate)) throw new PayrollPeriodLockedError(reportDate);
    } else if (session.pausedAt && (await periodLocks.isDateLocked(reportDate))) {
      reportDate = localDateOf(now);
    }

    // Every stamp-out reports the stint's quantities (OK + scrapped, both
    // possibly 0). Scrapped units also draw the operation's linked material.
    const quantityOk = input.quantityOk ?? 0;
    const quantityScrapped = input.quantityScrapped ?? 0;
    const hasQuantities = quantityOk > 0 || quantityScrapped > 0;
    const markDone = input.markOperationDone ?? false;

    // Materialbrist: the time report and the closed session below are
    // separate operations from the quantity report, so a report refused
    // inside its own transaction would leave the person stamped out with
    // nothing reported. The exact report is dry-run first, while nothing is
    // written — also for 0/0 with "operationen klar": that report still
    // tops the linked material up (a planned quantity raised in Ändra
    // material since the last report) and can be refused just the same.
    const reportsQuantities = hasQuantities || markDone;
    if (reportsQuantities) {
      await manufacturing.assertMaterialBeforeOperationReport(
        session.moOperationId,
        { quantityOk, quantityScrapped, scrapReason: input.scrapReason, scrapReasonId: input.scrapReasonId, markDone, employeeId: session.employeeId, createdBy },
        input.allowMaterialShortage
      );
    }

    // Paused time (away from work, e.g. gone home overnight) is excluded
    // from the reported hours; an ongoing pause counts up to stoppedAt.
    const hours = stampedHours(session, stoppedAt);

    // Dated on the stop time's local day (localDateOf, shared with the
    // automatic stamp-out) — a stint stopped just before midnight lands on
    // the day the work was done.
    // The stamp's kind (ställ/produktion, null = ej uppdelad) and resource
    // follow it — the terminal's stamp-out and a supervisor's Sluttid alike.
    // A stamp opened before 0192 has no resource: the report takes the
    // operation's, unchanged since the instämpling (Byt resurs is refused
    // while a stamp is open).
    const report = await repo.createTimeReport(
      {
        employeeId: session.employeeId,
        moOperationId: session.moOperationId,
        date: reportDate,
        hours,
        note: input.note,
        kind: session.kind,
      },
      createdBy,
      session.workCenterId
    );
    const closed = await repo.closeStampSession(sessionId, stoppedAt, report.id);
    if (!closed) {
      // Stamped out underneath us (the operation turned done and regel 10
      // closed every stamp on it) — that close already reported the time.
      await repo.deleteTimeReport(report.id);
      throw new StampSessionAlreadyStoppedError();
    }

    // Pallkort: the mo_reports row this stamp-out wrote, so the terminal can
    // print the REPORT's card (date + reporter) rather than the operation's.
    let reportId: string | null = null;
    if (reportsQuantities) {
      const totalHours = markDone ? await repo.sumReportedHoursForOperation(session.moOperationId) : undefined;
      const reported = await manufacturing.reportOperationQuantities(session.moOperationId, {
        quantityOk,
        quantityScrapped,
        scrapReason: input.scrapReason,
        scrapReasonId: input.scrapReasonId,
        actualTime: totalHours,
        markDone,
        employeeId: session.employeeId,
        createdBy: createdBy,
        source: "terminal",
        timeReportId: report.id,
        // The dry run above already answered; the session is closed and the
        // time report written, so this report must not be refused. Stock
        // can go negative through another report landing in between —
        // accepted (see assertMaterialBeforeOperationReport).
        materialShortageChecked: true,
      });
      reportId = reported.reportId;
    } else {
      // Nothing to report, but the stamp is still a report row on the TO
      // card, so its time can be undone there too.
      const timeOnly = await manufacturing.logTimeOnlyReport(session.moOperationId, {
        timeReportId: report.id,
        employeeId: session.employeeId,
        createdBy,
      });
      reportId = timeOnly?.id ?? null;
    }

    return { session: closed, timeReport: report, reportId };
  }

  return {
    async createEmployee(input: CreateEmployeeInput) {
      try {
        return await repo.createEmployee(input);
      } catch (err) {
        // The number is unique (as in updateEmployee) — a 500 before.
        if (isUniqueViolation(err)) throw new DuplicateEmployeeNumberError(input.employeeNumber);
        throw err;
      }
    },

    async getEmployee(id: string) {
      const row = await repo.findEmployeeById(id);
      if (!row) return null;
      const defaults = await repo.workCenterIdsByEmployee([id]);
      return { ...row, defaultWorkCenterIds: defaults.get(id) ?? [] };
    },

    async listEmployees() {
      return repo.listEmployees();
    },

    // Personalkatalog — names, numbers and Förvalda stationer only, for the
    // shop floor.
    async listEmployeeDirectory() {
      const [list, defaults] = await Promise.all([repo.listEmployeeDirectory(), repo.workCenterIdsByEmployee()]);
      // Förvalda stationer ride along so the terminal can preselect them.
      const rows = list.map((row) => ({ ...row, defaultWorkCenterIds: defaults.get(row.id) ?? [] }));
      return rows.sort((a, b) => a.employeeNumber.localeCompare(b.employeeNumber, "sv", { numeric: true }));
    },

    // Manually entered time report. Stamp-outs go through doStampOut instead
    // and land on the stop time's day: today (which can never sit inside a
    // locked period — a period is only lockable once its last day has
    // passed), a paused stamp's pause start (today when that day is locked)
    // or a supervisor's stop time, checked there.
    //
    // The order must take reports — released, in progress or done
    // (efterrapportering på Klar), the statuses rapporteringen accepts; a
    // cancelled, closed or not yet released order is refused like a stamp-in
    // on it. An unknown employee or operation is a bad body (400), not the
    // FK violation's 500 it used to be.
    async createTimeReport(input: CreateTimeReportInput, createdBy: string) {
      if (!(await repo.findEmployeeById(input.employeeId))) throw new EmployeeNotFoundError(input.employeeId);
      const operation = await manufacturing.getOperation(input.moOperationId);
      if (!operation) throw new MOOperationNotFoundError(input.moOperationId);
      const order = await manufacturing.getManufacturingOrder(operation.manufacturingOrderId);
      if (!order || !TIME_REPORTABLE_ORDER_STATUSES.has(order.status)) {
        throw new InvalidStatusTransitionError("Time can only be reported while the order is released, in progress or done");
      }
      if (await periodLocks.isDateLocked(input.date)) throw new PayrollPeriodLockedError(input.date);
      return repo.createTimeReport(input, createdBy);
    },

    async listTimeReports(query: ListTimeReportsQuery) {
      return repo.listTimeReports(query);
    },

    async listTimeReportsByManufacturingOrder(manufacturingOrderId: string) {
      return repo.listTimeReportsByManufacturingOrder(manufacturingOrderId);
    },

    // Frånvaro is health data: absentToday only reaches admin/supervisor
    // (the route decides), everyone else gets rows without the key.
    async listStampSessions(onlyOpen: boolean, opts: { employeeId?: string; includeAbsence?: boolean } = {}) {
      const rows = await repo.listStampSessions(onlyOpen, {
        employeeId: opts.employeeId,
        absenceDate: opts.includeAbsence ? localDateOf(new Date()) : undefined,
      });
      return opts.includeAbsence ? rows : rows.map(({ absentToday: _absent, ...row }) => row);
    },

    // The history, paged (the list pattern); absentToday as in the open list.
    async pageStampSessions(query: SessionHistoryQuery, opts: { includeAbsence?: boolean } = {}) {
      const page = await repo.pageStampSessions({
        ...query,
        absenceDate: opts.includeAbsence ? localDateOf(new Date()) : undefined,
      });
      return opts.includeAbsence
        ? page
        : { rows: page.rows.map(({ absentToday: _absent, ...row }) => row), total: page.total };
    },

    // Stämpla in: clock an employee in on an MO operation. Stamping in on a
    // released order means work has begun, so the MO auto-starts. An employee
    // can have several open stamp sessions at once (e.g. selecting multiple
    // operations at the terminal and starting them together) — the only
    // thing refused is stamping in twice on the *same* operation while a
    // session on it is already open.
    async stampIn(input: StampInInput, createdBy: string) {
      const employee = await repo.findEmployeeById(input.employeeId);
      if (!employee) throw new EmployeeNotFoundError(input.employeeId);
      if (!employee.active) throw new InactiveEmployeeError();

      const operation = await manufacturing.getOperation(input.moOperationId);
      if (!operation) throw new MOOperationNotFoundError(input.moOperationId);
      if (operation.status === "done") {
        throw new InvalidStatusTransitionError("Cannot stamp in on an operation that is already done");
      }

      const order = await manufacturing.getManufacturingOrder(operation.manufacturingOrderId);
      if (!order || (order.status !== "released" && order.status !== "in_progress")) {
        throw new InvalidStatusTransitionError(
          "Stamping is only possible while the order is released or in progress"
        );
      }
      // Terminalens gamla lista: the station the terminal showed is no longer
      // the operation's. Asked here, before the order is started or the
      // attendance opened; createStampSession asks again on the locked row,
      // so a switch committing in between is refused too.
      const expectWorkCenter = (workCenterId: string) => {
        if (input.workCenterId !== undefined && workCenterId !== input.workCenterId) throw new StampWorkCenterChangedError();
      };
      expectWorkCenter(operation.workCenterId);
      // The same questions on the locked operation and order: a report that
      // made the operation done, or a Slutför order / Makulera, committing
      // between the reads above and the insert is refused too — never an
      // open stamp on a done operation or a cancelled order.
      const expectStampable = (locked: StampTargetState) => {
        // Stämpla on a phone: still present on the locked attendance — a Gå
        // hem committing since the check below refuses the stamp, and one
        // that comes after waits and pauses it with the rest.
        if (input.requireAttendance === true && locked.attendancePresent !== true) throw new NotPresentError();
        if (locked.operationStatus === "done") {
          throw new InvalidStatusTransitionError("Cannot stamp in on an operation that is already done");
        }
        if (locked.orderStatus !== "released" && locked.orderStatus !== "in_progress") {
          throw new InvalidStatusTransitionError("Stamping is only possible while the order is released or in progress");
        }
        expectWorkCenter(locked.workCenterId);
      };

      if (await repo.hasOpenStampSessionForOperation(input.employeeId, input.moOperationId)) {
        throw new AlreadyStampedInError();
      }

      // Regel 5: stamping in on work means the employee is here — without
      // an open attendance the stamp clocks them in too (and resumes work
      // paused by the previous Gå hem, exactly like Kom). That can need a
      // sen ankomst reason, asked before anything (the order's start) is
      // written. Not from a phone (requireAttendance): there the stamp is
      // refused instead, before anything is written.
      const present = await repo.hasOpenAttendanceSession(input.employeeId);
      if (input.requireAttendance === true && !present) throw new NotPresentError();
      const startsAttendance = !present;
      const at = clock();
      if (input.attendanceReason) await assertActiveReason(input.attendanceReason.reasonId);
      if (startsAttendance) await assertArrivalReason(input.employeeId, at, input.attendanceReason);

      if (order.status === "released") {
        try {
          await manufacturing.start(order.id);
        } catch (err) {
          // Started by a simultaneous first stamp (another employee, a
          // double tap) — the order is under way, which is all this needs.
          if (!(err instanceof InvalidStatusTransitionError)) throw err;
          if ((await manufacturing.getManufacturingOrder(order.id))?.status !== "in_progress") throw err;
        }
      }

      let attendanceStarted = false;
      if (startsAttendance) {
        try {
          await beginAttendance(input.employeeId, createdBy, at, input.attendanceReason);
          attendanceStarted = true;
        } catch (err) {
          // Clocked in by a simultaneous stamp — present all the same.
          if (!(err instanceof AlreadyPresentError)) throw err;
        }
      }
      let session;
      try {
        // Ställ/produktion when the terminal sent it — never required.
        session = await repo.createStampSession(input.employeeId, input.moOperationId, createdBy, input.kind ?? null, expectStampable, {
          lockAttendance: input.requireAttendance === true,
        });
      } catch (err) {
        if (isUniqueViolation(err, ONE_OPEN_STAMP)) throw new AlreadyStampedInError();
        throw err;
      }
      return { ...session, attendanceStarted };
    },

    // Stämpla ut: close the session, materialize a time report from the
    // elapsed time, and optionally mark the operation done with its total
    // reported time as actual time (efterkalkyl input).
    async stampOut(sessionId: string, input: StampOutInput, createdBy: string) {
      return doStampOut(sessionId, input, createdBy);
    },

    // GDPR (#2): what Radera/Anonymisera would do for the employee now, and
    // what blocks it. Null when the employee does not exist.
    async getEmployeeErasure(id: string) {
      const employee = await repo.findEmployeeById(id);
      if (!employee) return null;
      return erasurePlan(employee, await repo.readErasureFacts(id));
    },

    async deleteEmployee(id: string, userId: string) {
      return erase(id, "delete", userId);
    },

    async anonymizeEmployee(id: string, userId: string) {
      return erase(id, "anonymize", userId);
    },

    async updateEmployee(id: string, input: UpdateEmployeeInput) {
      const current = await repo.findEmployeeById(id);
      if (current?.anonymizedAt) throw new EmployeeAnonymizedError(id);
      if (input.defaultWeekScheduleId != null && !(await repo.weekScheduleExists(input.defaultWeekScheduleId))) {
        throw new WeekScheduleNotFoundError(input.defaultWeekScheduleId);
      }
      if (input.defaultWorkCenterIds !== undefined) {
        const [missing] = await repo.missingWorkCenterIds(input.defaultWorkCenterIds);
        if (missing !== undefined) throw new WorkCenterNotFoundError(missing);
      }
      let row;
      try {
        row = await repo.updateEmployee(id, input);
      } catch (err) {
        if (isUniqueViolation(err)) throw new DuplicateEmployeeNumberError(input.employeeNumber ?? "");
        // A work center deleted between the check above and the insert.
        if (isForeignKeyViolation(err, "employee_work_centers_work_center_id_work_centers_id_fk")) {
          const [gone] = await repo.missingWorkCenterIds(input.defaultWorkCenterIds ?? []);
          throw new WorkCenterNotFoundError(gone ?? "");
        }
        throw err;
      }
      if (!row) throw new EmployeeNotFoundError(id);
      const defaults = await repo.workCenterIdsByEmployee([id]);
      return { ...row, defaultWorkCenterIds: defaults.get(id) ?? [] };
    },

    async listAttendanceSessions(onlyOpen: boolean) {
      return repo.listAttendanceSessions(onlyOpen);
    },

    // The history, paged (the list pattern) — the open list above is bounded
    // by the number of people present.
    async pageAttendanceSessions(query: SessionHistoryQuery) {
      return repo.pageAttendanceSessions(query);
    },

    // Närvarostämpling kom: attendance is independent of work stamps and
    // never parallel — one open attendance per employee, always.
    async attendanceIn(input: AttendanceInInput, createdBy: string) {
      const employee = await repo.findEmployeeById(input.employeeId);
      if (!employee) throw new EmployeeNotFoundError(input.employeeId);
      if (!employee.active) throw new InactiveEmployeeError();
      if (input.reason) await assertActiveReason(input.reason.reasonId);
      const open = await repo.findOpenAttendanceSession(input.employeeId);
      // Resume any work paused by the previous going-home — the pause folds
      // into pausedSeconds and is excluded from reported hours.
      const now = clock();
      if (!open) {
        await assertArrivalReason(input.employeeId, now, input.reason);
        return beginAttendance(input.employeeId, createdBy, now, input.reason);
      }

      // Stockholm days (localDateOf) — the container's own zone may be UTC.
      const today = localDateOf(now);
      if (localDateOf(open.startedAt) >= today) throw new AlreadyPresentError();
      if (!input.forgottenStoppedAt) throw new AttendanceOpenFromEarlierDayError(open.id, open.startedAt);

      // Regel 8: the forgotten Gå hem, then today's attendance.
      const stop = new Date(input.forgottenStoppedAt);
      if (stop <= open.startedAt || localDateOf(stop) >= today) throw new InvalidAttendanceIntervalError();
      for (const date of new Set([localDateOf(open.startedAt), localDateOf(stop)])) {
        if (await periodLocks.isDateLocked(date)) throw new PayrollPeriodLockedError(date);
      }
      // The forgotten stop time is an estimate and asks for no reason;
      // today's new attendance is judged like any other.
      await assertArrivalReason(input.employeeId, now, input.reason, { id: open.id, startedAt: open.startedAt, stop });
      let session;
      try {
        session = await repo.closeForgottenAndBegin(input.employeeId, open.id, stop, now, createdBy, toStampReason(input.reason));
      } catch (err) {
        // The forgotten one was closed and today's opened by a simultaneous
        // request that won the one-open-attendance index.
        if (isUniqueViolation(err, ONE_OPEN_ATTENDANCE)) throw new AlreadyPresentError();
        throw err;
      }
      // Someone else closed it in between (double tap, retry) — they also
      // opened today's attendance.
      if (!session) throw new AlreadyPresentError();
      await audit.log({
        entityType: "attendance_session",
        entityId: open.id,
        action: "updated",
        detail: { employeeId: input.employeeId, before: { stoppedAt: null }, after: { stoppedAt: stop }, forgotten: true },
        userId: createdBy,
      });
      return session;
    },

    // Närvarostämpling gå: going home PAUSES any open work stamps — the
    // employee stays stamped in, but the away time is excluded from reported
    // hours and the work resumes at the next attendance-in.
    //
    // Närvaroavvikelser: before anything is written the stop is judged at
    // `at` — tidig hemgång (unless Ta ut ATF explains it) and, when the day
    // gets overtime by payroll's own rule, how it is compensated. A missing
    // answer is a 409 the terminal turns into its questions; the answers are
    // stored in the same transaction that closes the attendance.
    async attendanceOut(sessionId: string, createdBy: string, input: AttendanceOutInput = {}) {
      const session = await repo.findAttendanceSessionById(sessionId);
      if (!session) throw new AttendanceSessionNotFoundError(sessionId);
      if (session.stoppedAt) throw new AttendanceSessionAlreadyStoppedError();

      // One instant for the judgement, the stop and the paused work, so a
      // later correction of the stop time (regel 7) finds the pause exactly
      // where the attendance stopped.
      const at = clock();
      const date = localDateOf(at);

      if (input.reason) await assertActiveReason(input.reason.reasonId);
      if (input.atfTransactionId) {
        // Kept for older terminals: the id Ta ut ATF sends must be today's
        // withdrawal by this employee. The exemption itself no longer needs
        // it — any withdrawal that day explains leaving early (below).
        const atf = await repo.findAtfTransactionById(input.atfTransactionId);
        if (!atf || atf.employeeId !== session.employeeId || atf.type !== "withdrawal" || atf.date !== date) {
          throw new AtfTransactionMismatchError(input.atfTransactionId);
        }
      }

      let disposition: OvertimeDisposition | null = null;
      if (deviations && !(await periodLocks.isDateLocked(date))) {
        const settings = await deviationCheck("settings", session.employeeId, null, () => deviations.settings.getSettings());
        let reasonQuestion: { kind: "late" | "early"; minutes: number; scheduledTime: string } | null = null;
        let overtimeQuestion: OvertimeQuestion | null = null;

        // An attendance open since an earlier day is a forgotten Gå hem (or a
        // night shift past midnight): its stop time is not a departure from
        // today's schedule and its "overtime" is the night, which the
        // supervisor corrects — asking about either would only store a
        // meaningless answer.
        const sameDay = localDateOf(session.startedAt) === date;

        if (settings?.attendanceReasonRequired && !input.reason && sameDay) {
          const early = await deviationCheck("tidig hemgång", session.employeeId, null, async () =>
            assessDeparture({
              date,
              schedule: await scheduleOn(session.employeeId, date),
              startedAt: session.startedAt,
              at,
              // Ta ut ATF: the same rule as the attestation's Avvikelser.
              atfWithdrawal:
                input.atfTransactionId !== undefined || (await repo.hasAtfWithdrawalOnDay(session.employeeId, date)),
              settings,
            })
          );
          if (early?.requiresReason) {
            reasonQuestion = { kind: early.kind, minutes: early.minutes, scheduledTime: early.scheduledTime };
          }
        }

        if (settings?.terminalOvertimeChoice && !input.overtimeDisposition && sameDay) {
          overtimeQuestion = await deviationCheck("övertid", session.employeeId, null, async () => {
            const day = await deviations.previewDay(session.employeeId, date, { closeOpenAt: at });
            const minutes = day.overtimeMinutes + day.overtimeOffScheduleMinutes;
            return minutes > 0
              ? { minutes, offSchedule: day.overtimeOffScheduleMinutes > 0, current: day.overtimeDisposition }
              : null;
          });
        }

        if (reasonQuestion || overtimeQuestion) throw new AttendanceInputRequiredError(reasonQuestion, overtimeQuestion);
        // A choice sent is stored (the last Gå hem of the day wins); in a
        // locked period nothing is asked and nothing written.
        disposition = input.overtimeDisposition ?? null;
      }

      let dispositionId: string | null = null;
      const stopped = await repo.stopAttendance(sessionId, session.employeeId, at, toStampReason(input.reason), async (tx) => {
        if (disposition) {
          const row = await deviations!.dispositionWriter.upsert(tx, session.employeeId, date, disposition, createdBy);
          dispositionId = row.id;
        }
      });
      if (!stopped) throw new AttendanceSessionAlreadyStoppedError();

      // Plain Gå hem was never logged (the session is the record); the log
      // gets the answers the terminal collected.
      if (input.reason || disposition || input.atfTransactionId) {
        await audit.log({
          entityType: "attendance_session",
          entityId: sessionId,
          action: "attendance_stopped",
          detail: {
            employeeId: session.employeeId,
            stoppedAt: at,
            stopReasonId: input.reason?.reasonId ?? null,
            stopNote: input.reason?.note || null,
            overtimeDisposition: disposition,
            atfTransactionId: input.atfTransactionId ?? null,
            // How much open work this Gå hem paused (regel 1).
            pausedWorkSessions: stopped.pausedWorkSessions,
          },
          userId: createdBy,
        });
      }
      if (disposition && dispositionId) {
        await audit.log({
          entityType: "overtime_disposition",
          entityId: dispositionId,
          action: "set",
          detail: { employeeId: session.employeeId, date, disposition, source: "terminal" },
          userId: createdBy,
        });
      }
      return stopped;
    },

    // Supervisor correction: merges the given fields onto the existing
    // session. `stoppedAt: null` re-opens a previously stopped session (e.g.
    // it was closed too early) — that can never collide with another open
    // session for the same employee, since attendance is never parallel.
    // Both the old and new local dates are guarded against a locked payroll
    // period, since either side of the edit could move hours into/out of a
    // frozen basis.
    // --- Stämplingar (Personal & lön, 2026-11-22) -------------------------
    // One employee's Stockholm day: attendance, absence and work stamps, for
    // correcting them in one place. Spec:
    // private/superpowers/specs/2026-11-22-stamplingar-design.md.

    async getStampDay(employeeId: string, date: string) {
      const employee = await repo.findEmployeeById(employeeId);
      if (!employee) throw new EmployeeNotFoundError(employeeId);
      const from = new Date(stockholmInstant(date, "00:00"));
      const to = new Date(stockholmInstant(addDays(date, 1), "00:00"));
      const day = await repo.stampDay(employeeId, date, from, to);
      const reportByTimeReport = new Map(day.reports.map((r) => [r.timeReportId, r]));
      const scrapByReport = new Map(day.scrap.map((s) => [s.moReportId, s]));
      return {
        employee: { id: employee.id, employeeNumber: employee.employeeNumber, name: employee.name },
        date,
        periodLocked: await periodLocks.isDateLocked(date),
        attendance: day.attendance.map((a) => ({
          id: a.id,
          startedAt: a.startedAt,
          stoppedAt: a.stoppedAt,
          startReasonId: a.startReasonId,
          startNote: a.startNote,
          stopReasonId: a.stopReasonId,
          stopNote: a.stopNote,
        })),
        absences: day.absences,
        stamps: day.stamps.map((stamp) => {
          const report = stamp.timeReportId ? (reportByTimeReport.get(stamp.timeReportId) ?? null) : null;
          const scrap = report ? scrapByReport.get(report.id) : undefined;
          const { pausedSeconds, hours, ...rest } = stamp;
          return {
            ...rest,
            hours: hours === null ? null : Number(hours),
            pauseMinutes: Math.round(Number(pausedSeconds) / 60),
            // Before the report log: only the times can be corrected.
            legacy: stamp.timeReportId !== null && report === null,
            report: report
              ? {
                  id: report.id,
                  source: report.source,
                  quantityOk: Number(report.quantityOk),
                  quantityScrapped: Number(report.quantityScrapped),
                  quantityReceived: Number(report.quantityReceived),
                  markedDone: report.markedDone,
                  scrapReasonId: scrap?.reasonId ?? null,
                  scrapReasonName: scrap?.reasonName ?? null,
                  scrapReason: scrap?.reason ?? null,
                }
              : null,
          };
        }),
        manualReports: day.manual.map((r) => ({ ...r, hours: Number(r.hours) })),
      };
    },

    // A closed work stamp as it should be. Times, pause, type and note only
    // ⇒ the stamp and its time report change in place (the report log is
    // untouched). Another operation or other quantities ⇒ the stamp's report
    // is undone and a new one written in ONE transaction
    // (manufacturing.replaceStampReport), material, goods and scrap with it.
    async correctWorkStamp(stampId: string, input: WorkStampInput, userId: string) {
      const session = await repo.findStampSessionById(stampId);
      if (!session) throw new StampSessionNotFoundError(stampId);
      if (!session.stoppedAt) throw new StampSessionOpenError();
      const times = workStampTimes(input, session);
      const kind = input.kind === undefined ? session.kind : input.kind;
      const live = session.timeReportId ? await repo.findLiveStampReport(session.timeReportId) : null;
      const oldTimeReport = session.timeReportId ? await repo.findTimeReportById(session.timeReportId) : null;
      const legacy = session.timeReportId !== null && live === null;
      const note = input.note === undefined ? (oldTimeReport?.note ?? null) : input.note || null;
      const sameOperation = input.moOperationId === session.moOperationId;
      const sameQuantities =
        live !== null &&
        Number(live.report.quantityOk) === input.quantityOk &&
        Number(live.report.quantityScrapped) === input.quantityScrapped &&
        live.report.markedDone === input.markOperationDone &&
        (input.quantityScrapped === 0 ||
          ((live.scrapReasonId ?? undefined) === input.scrapReasonId && (live.scrapReason ?? "") === (input.scrapReason ?? "")));
      const noQuantities = input.quantityOk === 0 && input.quantityScrapped === 0 && !input.markOperationDone;
      if (legacy && (!sameOperation || !noQuantities)) throw new StampReportMissingError();
      const inPlace = oldTimeReport !== null && sameOperation && (sameQuantities || legacy);

      // The time report's payroll-period rule, as its own correction: the
      // old and the new day, unless only the type changes.
      const onlyKind =
        inPlace && oldTimeReport.date === times.date && Number(oldTimeReport.hours) === times.hours && (oldTimeReport.note ?? null) === note;
      if (!onlyKind) {
        for (const date of new Set([oldTimeReport?.date, times.date].filter((d): d is string => d !== undefined))) {
          if (await periodLocks.isDateLocked(date)) throw new PayrollPeriodLockedError(date);
        }
      }

      const expected: StampExpected = {
        id: session.id,
        moOperationId: session.moOperationId,
        startedAt: session.startedAt,
        stoppedAt: session.stoppedAt,
        pausedSeconds: session.pausedSeconds,
        kind: session.kind,
      };
      const before = {
        moOperationId: session.moOperationId,
        startedAt: session.startedAt,
        stoppedAt: session.stoppedAt,
        pausedSeconds: Number(session.pausedSeconds),
        kind: session.kind,
        hours: oldTimeReport ? Number(oldTimeReport.hours) : null,
        note: oldTimeReport?.note ?? null,
        quantityOk: live ? Number(live.report.quantityOk) : null,
        quantityScrapped: live ? Number(live.report.quantityScrapped) : null,
        markedDone: live?.report.markedDone ?? null,
      };
      const after = {
        moOperationId: input.moOperationId,
        startedAt: times.startedAt,
        stoppedAt: times.stoppedAt,
        pausedSeconds: times.pausedSeconds,
        kind,
        hours: times.hours,
        note,
        quantityOk: inPlace ? before.quantityOk : input.quantityOk,
        quantityScrapped: inPlace ? before.quantityScrapped : input.quantityScrapped,
        markedDone: inPlace ? before.markedDone : input.markOperationDone,
      };

      if (inPlace) {
        const ok = await repo.correctStampInPlace(
          { ...expected, timeReportId: session.timeReportId },
          { startedAt: times.startedAt, stoppedAt: times.stoppedAt, pausedSeconds: times.pausedSeconds, kind },
          { date: times.date, hours: times.hours, kind, note }
        );
        if (!ok) throw new StampSessionChangedError();
      } else {
        await assertStampTarget(input.moOperationId);
        let timeReportId = "";
        let workCenterId: string | null = null;
        await manufacturing.replaceStampReport(
          {
            undoReportId: live?.report.id ?? null,
            report: stampReport(input, session.employeeId),
            userId,
          },
          {
            writeTimeReport: async (tx, operationWorkCenterId) => {
              // The resource the stint was stamped on stays, unless the stamp
              // moves to another operation (then that one's, as a stamp-in).
              workCenterId = sameOperation && session.workCenterId ? session.workCenterId : operationWorkCenterId;
              timeReportId = await insertTimeReportInTx(tx, {
                employeeId: session.employeeId,
                moOperationId: input.moOperationId,
                date: times.date,
                hours: times.hours,
                kind,
                workCenterId,
                note,
                createdBy: userId,
              });
              return timeReportId;
            },
            finish: async (tx) => {
              const values = {
                moOperationId: input.moOperationId,
                startedAt: times.startedAt,
                stoppedAt: times.stoppedAt,
                pausedSeconds: times.pausedSeconds,
                kind,
                workCenterId,
              };
              if (!(await rewriteStampInTx(tx, expected, values, timeReportId))) throw new StampSessionChangedError();
            },
          }
        );
      }

      await audit.log({
        entityType: "stamp_session",
        entityId: stampId,
        action: "corrected",
        detail: { employeeId: session.employeeId, reportRedone: !inPlace, before, after },
        userId,
      });
      return { id: stampId, reportRedone: !inPlace };
    },

    // Rapportera (Tillverkning → Rapportera, 2026-11-24): an operation's time
    // and quantities reported by hand in one go — a manual time report (no
    // stamp) and its report in ONE transaction, the Stämplingar path with
    // nothing to undo and source manual_report, so Ångra rapportering on the
    // TO card takes both back. The checks are a manual time report's (the
    // employee exists, the day's payroll period is open — the order's status
    // in the report's transaction) plus Lägg till arbete's: not a lego
    // operation (reported on its IO). The time report gets the operation's
    // resource, read under the report's lock on the operation.
    async createOperationReport(input: OperationReportInput, userId: string) {
      if (!(await repo.findEmployeeById(input.employeeId))) throw new EmployeeNotFoundError(input.employeeId);
      if (await periodLocks.isDateLocked(input.date)) throw new PayrollPeriodLockedError(input.date);
      await assertStampTarget(input.moOperationId);
      let timeReportId = "";
      const result = await manufacturing.replaceStampReport(
        {
          undoReportId: null,
          report: {
            operationId: input.moOperationId,
            quantityOk: input.quantityOk,
            quantityScrapped: input.quantityScrapped,
            scrapReason: input.scrapReason,
            scrapReasonId: input.scrapReasonId,
            markDone: input.markOperationDone,
            employeeId: input.employeeId,
            allowMaterialShortage: input.allowMaterialShortage,
          },
          userId,
          source: "manual_report",
        },
        {
          writeTimeReport: async (tx, operationWorkCenterId) => {
            timeReportId = await insertTimeReportInTx(tx, {
              employeeId: input.employeeId,
              moOperationId: input.moOperationId,
              date: input.date,
              hours: input.hours,
              kind: input.kind ?? null,
              workCenterId: operationWorkCenterId,
              note: input.note || null,
              createdBy: userId,
            });
            return timeReportId;
          },
          finish: async () => {},
        }
      );
      return { ...result, timeReportId };
    },

    // A work stamp registered afterwards (efterregistrering): a closed stamp,
    // its time report and its report in one transaction.
    async createWorkStamp(employeeId: string, input: WorkStampInput, userId: string) {
      const employee = await repo.findEmployeeById(employeeId);
      if (!employee) throw new EmployeeNotFoundError(employeeId);
      const times = workStampTimes(input, null);
      if (await periodLocks.isDateLocked(times.date)) throw new PayrollPeriodLockedError(times.date);
      await assertStampTarget(input.moOperationId);
      const kind = input.kind ?? null;
      const note = input.note || null;
      let timeReportId = "";
      let workCenterId: string | null = null;
      let stampId = "";
      await manufacturing.replaceStampReport(
        { undoReportId: null, report: stampReport(input, employeeId), userId },
        {
          writeTimeReport: async (tx, operationWorkCenterId) => {
            workCenterId = operationWorkCenterId;
            timeReportId = await insertTimeReportInTx(tx, {
              employeeId,
              moOperationId: input.moOperationId,
              date: times.date,
              hours: times.hours,
              kind,
              workCenterId,
              note,
              createdBy: userId,
            });
            return timeReportId;
          },
          finish: async (tx) => {
            stampId = await insertClosedStampInTx(tx, {
              employeeId,
              moOperationId: input.moOperationId,
              startedAt: times.startedAt,
              stoppedAt: times.stoppedAt,
              pausedSeconds: times.pausedSeconds,
              kind,
              workCenterId,
              timeReportId,
              createdBy: userId,
            });
          },
        }
      );
      await audit.log({
        entityType: "stamp_session",
        entityId: stampId,
        action: "created",
        detail: {
          employeeId,
          moOperationId: input.moOperationId,
          startedAt: times.startedAt,
          stoppedAt: times.stoppedAt,
          pausedSeconds: times.pausedSeconds,
          kind,
          hours: times.hours,
          quantityOk: input.quantityOk,
          quantityScrapped: input.quantityScrapped,
          markedDone: input.markOperationDone,
        },
        userId,
      });
      return { id: stampId };
    },

    // Ta bort: the stamp's report undone (material back, goods out, scrap and
    // time report gone) and the stamp deleted, in one transaction.
    async deleteWorkStamp(stampId: string, userId: string) {
      const session = await repo.findStampSessionById(stampId);
      if (!session) throw new StampSessionNotFoundError(stampId);
      if (!session.stoppedAt) throw new StampSessionOpenError();
      const live = session.timeReportId ? await repo.findLiveStampReport(session.timeReportId) : null;
      if (session.timeReportId !== null && live === null) throw new StampReportMissingError();
      const oldTimeReport = session.timeReportId ? await repo.findTimeReportById(session.timeReportId) : null;
      if (oldTimeReport && (await periodLocks.isDateLocked(oldTimeReport.date))) {
        throw new PayrollPeriodLockedError(oldTimeReport.date);
      }
      const expected: StampExpected = {
        id: session.id,
        moOperationId: session.moOperationId,
        startedAt: session.startedAt,
        stoppedAt: session.stoppedAt,
        pausedSeconds: session.pausedSeconds,
        kind: session.kind,
      };
      if (live) {
        await manufacturing.replaceStampReport(
          { undoReportId: live.report.id, report: null, userId },
          {
            writeTimeReport: async () => {
              throw new Error("A removed stamp writes no time report");
            },
            finish: async (tx) => {
              if (!(await deleteStampInTx(tx, expected))) throw new StampSessionChangedError();
            },
          }
        );
      } else if (!(await repo.deleteStampWithoutReport(expected))) {
        throw new StampSessionChangedError();
      }
      await audit.log({
        entityType: "stamp_session",
        entityId: stampId,
        action: "deleted",
        detail: {
          employeeId: session.employeeId,
          moOperationId: session.moOperationId,
          startedAt: session.startedAt,
          stoppedAt: session.stoppedAt,
          hours: oldTimeReport ? Number(oldTimeReport.hours) : null,
          quantityOk: live ? Number(live.report.quantityOk) : null,
          quantityScrapped: live ? Number(live.report.quantityScrapped) : null,
        },
        userId,
      });
    },

    // A forgotten day's attendance, registered afterwards — closed, inside
    // open payroll periods, not overlapping the employee's other attendance.
    async createAttendanceSession(employeeId: string, input: CreateAttendanceSessionInput, userId: string) {
      const startedAt = new Date(input.startedAt);
      const stoppedAt = new Date(input.stoppedAt);
      if (stoppedAt <= startedAt || stoppedAt.getTime() > Date.now() + 60_000) throw new InvalidAttendanceIntervalError();
      if (input.startReasonId) await assertActiveReason(input.startReasonId);
      if (input.stopReasonId) await assertActiveReason(input.stopReasonId);
      for (const date of new Set([localDateOf(startedAt), localDateOf(stoppedAt)])) {
        if (await periodLocks.isDateLocked(date)) throw new PayrollPeriodLockedError(date);
      }
      const values = {
        startedAt,
        stoppedAt,
        startReasonId: input.startReasonId ?? null,
        startNote: input.startNote || null,
        stopReasonId: input.stopReasonId ?? null,
        stopNote: input.stopNote || null,
      };
      const result = await repo.createClosedAttendance(employeeId, values, userId);
      if (!result.ok) {
        if (result.reason === "employee_not_found") throw new EmployeeNotFoundError(employeeId);
        throw new AttendanceOverlapError();
      }
      await audit.log({
        entityType: "attendance_session",
        entityId: result.row.id,
        action: "created",
        detail: { employeeId, ...values },
        userId,
      });
      return result.row;
    },

    async updateAttendanceSession(id: string, input: UpdateAttendanceSessionInput, userId: string) {
      const existing = await repo.findAttendanceSessionById(id);
      if (!existing) throw new AttendanceSessionNotFoundError(id);

      const newStartedAt = input.startedAt !== undefined ? new Date(input.startedAt) : existing.startedAt;
      const reopening = input.stoppedAt === null && existing.stoppedAt !== null;
      const newStoppedAt =
        input.stoppedAt === undefined ? existing.stoppedAt : input.stoppedAt === null ? null : new Date(input.stoppedAt);

      if (newStoppedAt !== null && newStoppedAt <= newStartedAt) {
        throw new InvalidAttendanceIntervalError();
      }
      // Nor a start time (same minute of slack): on an open attendance the
      // next Gå hem would stop it before it started.
      if (input.startedAt !== undefined && newStartedAt.getTime() > Date.now() + 60_000) {
        throw new AttendanceStartInFutureError();
      }
      // A stop time can't lie in the future (one minute of slack for clock
      // skew, as regel 6): it would pause work that is still going on.
      if (newStoppedAt !== null && newStoppedAt.getTime() > Date.now() + 60_000) {
        throw new InvalidAttendanceIntervalError();
      }

      if (reopening && (await repo.hasOpenAttendanceSession(existing.employeeId))) {
        throw new AlreadyPresentError();
      }

      const datesToCheck = new Set<string>([localDateOf(existing.startedAt), localDateOf(newStartedAt)]);
      if (existing.stoppedAt) datesToCheck.add(localDateOf(existing.stoppedAt));
      if (newStoppedAt) datesToCheck.add(localDateOf(newStoppedAt));
      for (const date of datesToCheck) {
        if (await periodLocks.isDateLocked(date)) throw new PayrollPeriodLockedError(date);
      }

      // The stamps' reasons: null clears, undefined keeps. A new reason must
      // be active; the one already on the session may have been inactivated
      // since and is kept as it is.
      const reasons = {
        startReasonId: input.startReasonId === undefined ? existing.startReasonId : input.startReasonId,
        startNote: input.startNote === undefined ? existing.startNote : input.startNote || null,
        stopReasonId: input.stopReasonId === undefined ? existing.stopReasonId : input.stopReasonId,
        stopNote: input.stopNote === undefined ? existing.stopNote : input.stopNote || null,
      };
      if (reasons.startReasonId && reasons.startReasonId !== existing.startReasonId) {
        await assertActiveReason(reasons.startReasonId);
      }
      if (reasons.stopReasonId && reasons.stopReasonId !== existing.stopReasonId) {
        await assertActiveReason(reasons.stopReasonId);
      }

      // Regel 7: the correction carries over to the employee's work stamps.
      const effect =
        existing.stoppedAt === null && newStoppedAt !== null
          ? { kind: "pause" as const, employeeId: existing.employeeId, at: newStoppedAt }
          : existing.stoppedAt !== null && newStoppedAt !== null && newStoppedAt.getTime() !== existing.stoppedAt.getTime()
            ? { kind: "move" as const, employeeId: existing.employeeId, from: existing.stoppedAt, to: newStoppedAt }
            : null;
      // Only what the supervisor changed is written, and only while both
      // times are still the ones read above (a Gå hem or another correction
      // in between ⇒ 409). Re-opening races a new Kom on the one-open index:
      // the loser gets the same 409 as attendanceIn's.
      const patch = {
        ...(input.startedAt !== undefined ? { startedAt: newStartedAt } : {}),
        ...(input.stoppedAt !== undefined ? { stoppedAt: newStoppedAt } : {}),
        ...(input.startReasonId !== undefined ? { startReasonId: reasons.startReasonId } : {}),
        ...(input.startNote !== undefined ? { startNote: reasons.startNote } : {}),
        ...(input.stopReasonId !== undefined ? { stopReasonId: reasons.stopReasonId } : {}),
        ...(input.stopNote !== undefined ? { stopNote: reasons.stopNote } : {}),
      };
      let corrected: Awaited<ReturnType<typeof repo.correctAttendanceWithWork>>;
      try {
        corrected = await repo.correctAttendanceWithWork(id, patch, { startedAt: existing.startedAt, stoppedAt: existing.stoppedAt }, effect);
      } catch (err) {
        if (isUniqueViolation(err, ONE_OPEN_ATTENDANCE)) throw new AlreadyPresentError();
        throw err;
      }
      const { session: updated, pausedWorkSessions, movedPauses } = corrected;
      if (!updated) throw new AttendanceSessionChangedError(id);

      await audit.log({
        entityType: "attendance_session",
        entityId: id,
        action: "updated",
        detail: {
          employeeId: existing.employeeId,
          before: {
            startedAt: existing.startedAt,
            stoppedAt: existing.stoppedAt,
            startReasonId: existing.startReasonId,
            startNote: existing.startNote,
            stopReasonId: existing.stopReasonId,
            stopNote: existing.stopNote,
          },
          after: { startedAt: newStartedAt, stoppedAt: newStoppedAt, ...reasons },
          // Regel 7's effect on the work stamps: paused at the new stop, or
          // pauses moved with it.
          pausedWorkSessions,
          movedPauses,
        },
        userId,
      });
      return { ...updated, pausedWorkSessions, movedPauses };
    },

    // Deleting does NOT touch stamp sessions — work stamps are independent
    // of attendance and pause bookkeeping on them is historical, so nothing
    // needs to be re-linked or re-paused. Which is why an OPEN attendance is
    // refused: its work would keep running with nothing left to pause it at
    // the next Gå hem (the night counted as worked time). Setting a stop time
    // pauses the work; the closed row can then be deleted.
    async deleteAttendanceSession(id: string, userId: string) {
      const existing = await repo.findAttendanceSessionById(id);
      if (!existing) throw new AttendanceSessionNotFoundError(id);
      if (existing.stoppedAt === null) throw new AttendanceSessionOpenError();

      const datesToCheck = new Set<string>([localDateOf(existing.startedAt)]);
      if (existing.stoppedAt) datesToCheck.add(localDateOf(existing.stoppedAt));
      for (const date of datesToCheck) {
        if (await periodLocks.isDateLocked(date)) throw new PayrollPeriodLockedError(date);
      }

      const deleted = await repo.deleteAttendanceSession(id);
      // Someone else deleted it in between.
      if (!deleted) throw new AttendanceSessionNotFoundError(id);
      // …or re-opened it (the repository deletes only a closed row).
      if (deleted === "open") throw new AttendanceSessionOpenError();
      await audit.log({
        entityType: "attendance_session",
        entityId: id,
        action: "deleted",
        detail: { employeeId: existing.employeeId, startedAt: existing.startedAt, stoppedAt: existing.stoppedAt },
        userId,
      });
      return deleted;
    },

    // Supervisor correction of a manually entered or terminal-materialized
    // time report. Both the old and new date are guarded against a locked
    // payroll period. Editing does NOT retro-adjust
    // mo_operations.quantity_completed/actualTime — efterkalkyl reads
    // time_reports on demand (sumReportedHoursForOperation / the operation's
    // "mark done" total), so there is no cascade to run here.
    async updateTimeReport(id: string, input: UpdateTimeReportInput, userId: string) {
      const existing = await repo.findTimeReportById(id);
      if (!existing) throw new TimeReportNotFoundError(id);

      const newDate = input.date ?? existing.date;
      const newHours = input.hours ?? Number(existing.hours);
      const newNote = input.note === undefined ? existing.note : input.note;
      // Rättning av typen: null = ej uppdelad, undefined keeps it.
      const newKind = input.kind === undefined ? existing.kind : input.kind;

      // The kind (ställ/produktion) never reaches the payroll — payroll reads
      // the attendance, not time_reports — so a correction of ONLY the kind
      // is allowed in a locked payroll period. Anything else (date, hours,
      // note) is guarded on both the old and the new date.
      const onlyKind = newDate === existing.date && newHours === Number(existing.hours) && newNote === existing.note;
      if (!onlyKind) {
        if (await periodLocks.isDateLocked(existing.date)) throw new PayrollPeriodLockedError(existing.date);
        if (await periodLocks.isDateLocked(newDate)) throw new PayrollPeriodLockedError(newDate);
      }

      const updated = await repo.updateTimeReport(id, { date: newDate, hours: newHours, note: newNote, kind: newKind });

      await audit.log({
        entityType: "time_report",
        entityId: id,
        action: "updated",
        detail: {
          employeeId: existing.employeeId,
          before: { date: existing.date, hours: existing.hours, note: existing.note, kind: existing.kind },
          after: { date: newDate, hours: newHours, note: newNote, kind: newKind },
        },
        userId,
      });
      return updated!;
    },

    // Deleting unlinks any stamp session automatically
    // (stamp_sessions.time_report_id is ON DELETE SET NULL) — the work stamp
    // row itself, and its pause bookkeeping, is untouched.
    async deleteTimeReport(id: string, userId: string) {
      const existing = await repo.findTimeReportById(id);
      if (!existing) throw new TimeReportNotFoundError(id);

      if (await periodLocks.isDateLocked(existing.date)) throw new PayrollPeriodLockedError(existing.date);

      const deleted = await repo.deleteTimeReport(id);
      await audit.log({
        entityType: "time_report",
        entityId: id,
        action: "deleted",
        detail: {
          employeeId: existing.employeeId,
          moOperationId: existing.moOperationId,
          date: existing.date,
          hours: existing.hours,
        },
        userId,
      });
      return deleted!;
    },
  };
}

export type TimeReportService = ReturnType<typeof createTimeReportService>;
