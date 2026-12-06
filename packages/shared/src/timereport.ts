import { z } from "zod";
import { listQuerySchema, sortParam } from "./list.js";
import { materialShortageOverrideSchema } from "./manufacturing.js";
import { blankSafe, numericMax, numericStep } from "./coerce.js";

// GET /time-reports (+ /csv): the list pattern with a sort on the Tidrapporter
// columns (sortParam).
export const listTimeReportsQuerySchema = listQuerySchema.extend({
  sort: sortParam(["employeeName", "manufacturingOrderNumber", "operationSequenceNo", "date", "hours", "kind", "source", "note"]),
});
export type ListTimeReportsQuery = z.infer<typeof listTimeReportsQuerySchema>;

// The stamp and attendance history (GET /stamp-sessions and
// GET /attendance-sessions without ?open=true): the list pattern, search on
// the employee (and for stamps the order number), filter on one employee.
export const sessionHistoryQuerySchema = listQuerySchema.extend({
  employeeId: z.string().uuid().optional(),
});
export type SessionHistoryQuery = z.infer<typeof sessionHistoryQuerySchema>;

export const createEmployeeSchema = z.object({
  employeeNumber: z.string().min(1).max(50),
  name: z.string().min(1).max(255),
  active: z.boolean().default(true),
});
export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;

// Personnummer, loosely validated (YYMMDD-XXXX or YYYYMMDD-XXXX, dash optional)
// — the register stores what payroll needs, it doesn't verify checksums.
const personalIdentityNumber = z.string().regex(/^\d{6,8}-?\d{4}$/, "Ogiltigt personnummer");

export const employmentTypes = ["hourly", "monthly"] as const;
export type EmploymentType = (typeof employmentTypes)[number];

// How overtime is compensated: paid out (övertidsersättning) or banked as
// comp time (komptid).
export const overtimeDispositions = ["payout", "comp"] as const;
export type OvertimeDisposition = (typeof overtimeDispositions)[number];

// ATF (arbetstidsförkortning): bank = tidbank, weekly = veckouttag.
export const atfModes = ["bank", "weekly"] as const;
export type AtfMode = (typeof atfModes)[number];

export const updateEmployeeSchema = z
  .object({
    employeeNumber: z.string().min(1).max(50).optional(),
    name: z.string().min(1).max(255).optional(),
    active: z.boolean().optional(),
    // Kontaktuppgifter
    phone: z.string().max(50).nullable().optional(),
    email: z.string().email().max(255).nullable().optional(),
    address: z.string().max(255).nullable().optional(),
    postalCode: z.string().max(20).nullable().optional(),
    city: z.string().max(100).nullable().optional(),
    // Anställningsdata
    personalIdentityNumber: personalIdentityNumber.nullable().optional(),
    employedFrom: z.string().date().nullable().optional(),
    employedTo: z.string().date().nullable().optional(),
    // Löneuppgifter — wage is timlön or månadslön depending on employmentType.
    employmentType: z.enum(employmentTypes).nullable().optional(),
    overtimeCompensation: z.enum(overtimeDispositions).optional(),
    wage: blankSafe(z.coerce.number().nonnegative().max(numericMax(10, 2))).nullable().optional(),
    weeklyHours: blankSafe(z.coerce.number().nonnegative().max(168)).nullable().optional(),
    // Standardveckoschema — null clears it.
    defaultWeekScheduleId: z.string().uuid().nullable().optional(),
    // ATF: mode bank (tidbank) / weekly (veckouttag); minutesPerWeek null =
    // follow the system setting; startDate null = no accrual.
    atfMode: z.enum(atfModes).optional(),
    atfMinutesPerWeek: z.number().int().min(0).max(600).nullable().optional(),
    atfStartDate: z.string().date().nullable().optional(),
    // Förvalda stationer — replaces the whole set; [] clears it.
    defaultWorkCenterIds: z.array(z.string().uuid()).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdateEmployeeInput = z.infer<typeof updateEmployeeSchema>;

// --- ATF (arbetstidsförkortning) ---

export const atfTransactionTypes = ["withdrawal", "adjustment"] as const;
export type AtfTransactionType = (typeof atfTransactionTypes)[number];

// Withdrawal (uttag) = positive minutes taken from the balance; adjustment
// (justering) = signed correction, e.g. ingående saldo.
export const createAtfTransactionSchema = z
  .object({
    date: z.string().date(),
    type: z.enum(atfTransactionTypes),
    minutes: z.number().int().min(-100_000).max(100_000),
    note: z.string().max(2000).optional(),
  })
  .refine((data) => data.type !== "withdrawal" || (data.minutes > 0 && data.minutes <= 1440), {
    message: "Ett uttag måste vara 1–1440 minuter",
  })
  .refine((data) => data.type !== "adjustment" || data.minutes !== 0, {
    message: "En justering kan inte vara 0 minuter",
  });
export type CreateAtfTransactionInput = z.infer<typeof createAtfTransactionSchema>;

// --- Scheman & kalender ---

// Rast (unpaid — deducted from working time) vs paus (paid — included).
export const scheduleBreakTypes = ["unpaid", "paid"] as const;
export type ScheduleBreakType = (typeof scheduleBreakTypes)[number];

// "HH:MM" — Postgres `time` columns return "HH:MM:SS"; the repository layer
// normalizes responses back to "HH:MM".
export const clockTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Ogiltigt klockslag (HH:MM)");

const scheduleBreakSchema = z.object({
  type: z.enum(scheduleBreakTypes),
  startTime: clockTimeSchema,
  endTime: clockTimeSchema,
});
export type ScheduleBreakInput = z.infer<typeof scheduleBreakSchema>;

export const createDayScheduleSchema = z.object({
  code: z.string().min(1).max(20),
  name: z.string().min(1).max(100),
  startTime: clockTimeSchema,
  endTime: clockTimeSchema,
  breaks: z.array(scheduleBreakSchema).default([]),
  active: z.boolean().default(true),
});
export type CreateDayScheduleInput = z.infer<typeof createDayScheduleSchema>;

// `breaks` is replaced wholesale when provided.
export const updateDayScheduleSchema = z
  .object({
    code: z.string().min(1).max(20).optional(),
    name: z.string().min(1).max(100).optional(),
    startTime: clockTimeSchema.optional(),
    endTime: clockTimeSchema.optional(),
    breaks: z.array(scheduleBreakSchema).optional(),
    active: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdateDayScheduleInput = z.infer<typeof updateDayScheduleSchema>;

// ISO weekday: 1 = Monday … 7 = Sunday. A weekday without an entry is a day
// off (ledig).
const weekScheduleDaySchema = z.object({
  weekday: z.number().int().min(1).max(7),
  dayScheduleId: z.string().uuid(),
});
export type WeekScheduleDayInput = z.infer<typeof weekScheduleDaySchema>;

// Utjämning (ATF och inarbetning): ordinary time and ATF per week, earned per
// workday; the week's last workday gets what the week still owes. null
// ordinaryMinutesPerWeek = no balancing. Needs the schedule_balancing system
// setting (else 400 schedule-balancing-off).
const ordinaryMinutesPerWeekSchema = z.number().int().min(60).max(10080).nullable();
const atfMinutesPerWeekSchema = z.number().int().min(0).max(600);

export const createWeekScheduleSchema = z.object({
  code: z.string().min(1).max(20),
  name: z.string().min(1).max(100),
  days: z.array(weekScheduleDaySchema).default([]),
  active: z.boolean().default(true),
  ordinaryMinutesPerWeek: ordinaryMinutesPerWeekSchema.default(null),
  atfMinutesPerWeek: atfMinutesPerWeekSchema.default(0),
});
export type CreateWeekScheduleInput = z.infer<typeof createWeekScheduleSchema>;

// `days` is replaced wholesale when provided.
export const updateWeekScheduleSchema = z
  .object({
    code: z.string().min(1).max(20).optional(),
    name: z.string().min(1).max(100).optional(),
    days: z.array(weekScheduleDaySchema).optional(),
    active: z.boolean().optional(),
    ordinaryMinutesPerWeek: ordinaryMinutesPerWeekSchema.optional(),
    atfMinutesPerWeek: atfMinutesPerWeekSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdateWeekScheduleInput = z.infer<typeof updateWeekScheduleSchema>;

// Förhandsvisning of a balanced week (Veckoscheman's form) — the same fields
// the save validates, computed server-side so the web never does the math.
export const weekSchedulePreviewSchema = z.object({
  days: z.array(weekScheduleDaySchema),
  ordinaryMinutesPerWeek: z.number().int().min(60).max(10080),
  atfMinutesPerWeek: atfMinutesPerWeekSchema.default(0),
});
export type WeekSchedulePreviewInput = z.infer<typeof weekSchedulePreviewSchema>;

// Helgdag — dayScheduleId null/absent = fully off (röd dag), set = reduced
// day (e.g. halvdag).
export const createHolidaySchema = z.object({
  date: z.string().date(),
  name: z.string().min(1).max(100),
  dayScheduleId: z.string().uuid().nullable().optional(),
});
export type CreateHolidayInput = z.infer<typeof createHolidaySchema>;

// Seed the company calendar with Swedish holidays for a year; dates that
// already have a holiday are left untouched.
export const generateSwedishHolidaysSchema = z.object({
  year: z.number().int().min(2000).max(2100),
});
export type GenerateSwedishHolidaysInput = z.infer<typeof generateSwedishHolidaysSchema>;

// Upsert semantics: setting an override for a week that already has one
// replaces it.
export const setWeekOverrideSchema = z.object({
  isoYear: z.number().int().min(2000).max(2100),
  isoWeek: z.number().int().min(1).max(53),
  weekScheduleId: z.string().uuid(),
});
export type SetWeekOverrideInput = z.infer<typeof setWeekOverrideSchema>;

// Upsert semantics; dayScheduleId null = ledig (beats holidays and week
// overrides — the most specific statement wins).
export const setDayOverrideSchema = z.object({
  date: z.string().date(),
  dayScheduleId: z.string().uuid().nullable(),
});
export type SetDayOverrideInput = z.infer<typeof setDayOverrideSchema>;

const toMinutes = (clockTime: string) => {
  const [hours = 0, minutes = 0] = clockTime.split(":").map(Number);
  return hours * 60 + minutes;
};

// Net working minutes of a day schedule: start→end minus unpaid breaks
// (raster). Paid breaks (pauser) count as working time. Shared between API
// validation/resolution and the web's display.
export function computeDayScheduleNetMinutes(schedule: {
  startTime: string;
  endTime: string;
  breaks: { type: ScheduleBreakType; startTime: string; endTime: string }[];
}): number {
  const gross = toMinutes(schedule.endTime) - toMinutes(schedule.startTime);
  const unpaid = schedule.breaks
    .filter((b) => b.type === "unpaid")
    .reduce((sum, b) => sum + (toMinutes(b.endTime) - toMinutes(b.startTime)), 0);
  return gross - unpaid;
}

// Avvikelseorsak on a stamp: a reason from attendance_deviation_reasons plus
// an optional comment. Asked for by the API (409 attendance-input-required)
// when the stamp is late/early beyond the tolerance; stored whenever sent.
export const attendanceReasonSchema = z.object({
  reasonId: z.string().uuid(),
  note: z.string().trim().max(500).optional(),
});
export type AttendanceReasonInput = z.infer<typeof attendanceReasonSchema>;

// Närvarostämpling (kom/gå).
export const attendanceInSchema = z.object({
  employeeId: z.string().uuid(),
  // Regel 8: when the employee went home on the day their still-open
  // attendance started (the terminal asks after a forgotten Gå hem).
  forgottenStoppedAt: z.string().datetime({ offset: true }).optional(),
  // Sen ankomst: the reason for the new attendance's late start.
  reason: attendanceReasonSchema.optional(),
});
export type AttendanceInInput = z.infer<typeof attendanceInSchema>;

// Gå hem — the body is optional (older terminals send none): the reason for
// an early departure, the day's overtime choice, and the ATF withdrawal a Ta
// ut ATF just made (it explains the departure, so no reason is asked).
export const attendanceOutSchema = z.object({
  reason: attendanceReasonSchema.optional(),
  overtimeDisposition: z.enum(overtimeDispositions).optional(),
  atfTransactionId: z.string().uuid().optional(),
});
export type AttendanceOutInput = z.infer<typeof attendanceOutSchema>;

// Terminalkod (Kräv kod i stämpelterminalen): the employee's own code at the
// stämpelterminal — exactly four digits, a string (0042 is a code). No rule
// against simple codes: 0000 and 1234 are allowed (the manual advises).
export const TERMINAL_PIN_LENGTH = 4;
export const terminalPinSchema = z.string().regex(/^\d{4}$/, "Koden ska vara exakt 4 siffror");
// Välj en kod (POST /employees/:id/terminal-pin) and the code after the
// anställningsnummer (POST …/terminal-pin/verify).
export const terminalPinInputSchema = z.object({ pin: terminalPinSchema });
export type TerminalPinInput = z.infer<typeof terminalPinInputSchema>;
// The header that carries the bevistoken a right code gave.
export const TERMINAL_PIN_HEADER = "x-terminal-pin-token";

// Ställ eller produktion (#14 etapp 3): what reported time was spent on, for
// the efterkalkyl's avvikelseanalys. Optional everywhere and never required by
// the server — null/absent = ej uppdelad. The terminal offers it with the
// setting timeKindSplit (Dela tid i ställ och produktion).
export const timeKinds = ["setup", "run"] as const;
export type TimeKind = (typeof timeKinds)[number];
export const timeKindSchema = z.enum(timeKinds);

export const createTimeReportSchema = z.object({
  employeeId: z.string().uuid(),
  moOperationId: z.string().uuid(),
  date: z.string().date(),
  hours: blankSafe(z.coerce.number().min(numericStep(2)).max(numericMax(10, 2))),
  note: z.string().max(2000).optional(),
  // Ställ/Produktion; null or absent = ej uppdelad.
  kind: timeKindSchema.nullable().optional(),
});
export type CreateTimeReportInput = z.infer<typeof createTimeReportSchema>;

// Supervisor corrections — a session/report must already exist, so every
// field here is optional and merged onto the existing row. `stoppedAt: null`
// re-opens an attendance session (see timereport.service.ts); `note: null`
// clears a time report's note.
export const updateAttendanceSessionSchema = z
  .object({
    startedAt: z.string().datetime({ offset: true }).optional(),
    stoppedAt: z.string().datetime({ offset: true }).nullable().optional(),
    // The stamps' reasons (Avvikelseorsaker) — null clears.
    startReasonId: z.string().uuid().nullable().optional(),
    startNote: z.string().trim().max(500).nullable().optional(),
    stopReasonId: z.string().uuid().nullable().optional(),
    stopNote: z.string().trim().max(500).nullable().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, "At least one field must be provided");
export type UpdateAttendanceSessionInput = z.infer<typeof updateAttendanceSessionSchema>;

export const updateTimeReportSchema = z
  .object({
    date: z.string().date().optional(),
    hours: blankSafe(z.coerce.number().min(numericStep(2)).max(numericMax(10, 2))).optional(),
    note: z.string().max(2000).nullable().optional(),
    // Rättning av typen: null = ej uppdelad, undefined keeps it.
    kind: timeKindSchema.nullable().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, "At least one field must be provided");
export type UpdateTimeReportInput = z.infer<typeof updateTimeReportSchema>;

// Stämpling — clock in on an MO operation at the stamp terminal.
export const stampInSchema = z.object({
  employeeId: z.string().uuid(),
  moOperationId: z.string().uuid(),
  // Regel 5: a stamp-in without attendance clocks the employee in, so it can
  // need the same sen ankomst reason as Stämpla in närvaro.
  attendanceReason: attendanceReasonSchema.optional(),
  // Ställ/Produktion (the terminal's two buttons with timeKindSplit on);
  // follows the stamp to its time report. Null or absent = ej uppdelad.
  // Ställ klart = stamp out 0/0, then stamp in again with kind "run".
  kind: timeKindSchema.nullable().optional(),
  // The station the terminal listed the operation on (#15): when the
  // operation has been switched to another resource since — an older list —
  // the stamp is refused (409 stamp-work-center-changed) instead of
  // starting work on a station the planner moved it from. Absent = no check.
  workCenterId: z.string().uuid().optional(),
  // Mobildelen's Stämpla (the user, 2026-12-06: work may be stamped on a
  // phone, närvaro never): true = the employee must already be present —
  // without an open attendance the stamp is refused (409 not-present)
  // instead of clocking them in (regel 5). Asked again under the
  // attendance's lock, so a Gå hem committing meanwhile is never undone.
  // Absent = the terminal's rule.
  requireAttendance: z.boolean().optional(),
});
export type StampInInput = z.infer<typeof stampInSchema>;

// Every stamp-out reports quantities for the stint: OK units and scrapped
// units (both may be 0, e.g. a pause). Scrap requires a reason and also
// consumes the operation's linked material.
export const stampOutSchema = z
  .object({
    note: z.string().max(2000).optional(),
    quantityOk: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).default(0),
    quantityScrapped: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).default(0),
    scrapReason: z.string().trim().max(500).optional(),
    // Kvalitet: the Avvikelseorsak (applies_scrap) — required by the API when
    // the register has an active scrap reason; scrapReason is then the
    // optional comment. Without any such reason the free text is the reason.
    scrapReasonId: z.string().uuid().optional(),
    // Also mark the operation as done (operationen är klar) when clocking out.
    markOperationDone: z.boolean().optional(),
    // Materialbrist: report anyway after a 409 material-shortage in mode
    // "warn" — see materialShortageOverrideSchema in manufacturing.ts.
    allowMaterialShortage: materialShortageOverrideSchema,
    // Supervisor stamp-out on Pågående arbete: when the stint actually
    // ended (regel 6). Admin/supervisor only — the route refuses it for
    // everyone else; the terminal never sends it.
    stoppedAt: z.string().datetime({ offset: true }).optional(),
  })
  .refine((data) => data.quantityScrapped === 0 || data.scrapReasonId !== undefined || (data.scrapReason ?? "").length > 0, {
    message: "Ange en kassationsorsak när kasserat antal är större än 0",
    path: ["scrapReason"],
  });
export type StampOutInput = z.infer<typeof stampOutSchema>;

// Stämplingar (Personal & lön, 2026-11-22): a supervisor corrects a closed
// work stamp, or registers one afterwards, as the whole stamp it should be —
// the server works out what changed. Times only (start, stop, pause, type,
// note) ⇒ the stamp and its time report change in place; another operation
// or other quantities ⇒ the stamp's report is undone and redone in one
// transaction, with material, finished goods and scrap following.
const workStampFields = {
  moOperationId: z.string().uuid(),
  startedAt: z.string().datetime({ offset: true }),
  stoppedAt: z.string().datetime({ offset: true }),
  // The stamp's paused time (gone home and back) — only the sum is stored
  // (stamp_sessions.paused_seconds), so it is corrected as one number.
  pauseMinutes: blankSafe(z.coerce.number().int().min(0).max(525_600)).default(0),
  kind: timeKindSchema.nullable().optional(),
  note: z.string().max(2000).nullable().optional(),
  quantityOk: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).default(0),
  quantityScrapped: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).default(0),
  scrapReason: z.string().trim().max(500).optional(),
  scrapReasonId: z.string().uuid().optional(),
  markOperationDone: z.boolean().default(false),
  allowMaterialShortage: materialShortageOverrideSchema,
};
const scrapReasonGiven = (data: { quantityScrapped: number; scrapReason?: string; scrapReasonId?: string }) =>
  data.quantityScrapped === 0 || data.scrapReasonId !== undefined || (data.scrapReason ?? "").length > 0;
const scrapReasonMessage = { message: "Ange en kassationsorsak när kasserat antal är större än 0", path: ["scrapReason"] };

export const workStampSchema = z.object(workStampFields).refine(scrapReasonGiven, scrapReasonMessage);
export type WorkStampInput = z.infer<typeof workStampSchema>;

// Rapportera (Tillverkning → Rapportera, 2026-11-24, the user's choices: time
// and quantities together, one operation at a time): one manual report of an
// operation — the employee's time on a day as a manual time report (no stamp)
// and the quantities, written in ONE transaction; Ångra rapportering on the
// TO card takes both back. Time is required (hours with two decimals, as a
// manual time report); the quantities may be 0/0 (time only).
export const operationReportSchema = z
  .object({
    moOperationId: z.string().uuid(),
    employeeId: z.string().uuid(),
    date: z.string().date(),
    hours: blankSafe(z.coerce.number().min(numericStep(2)).max(numericMax(10, 2))),
    kind: timeKindSchema.nullable().optional(),
    note: z.string().max(2000).optional(),
    quantityOk: workStampFields.quantityOk,
    quantityScrapped: workStampFields.quantityScrapped,
    scrapReason: workStampFields.scrapReason,
    scrapReasonId: workStampFields.scrapReasonId,
    markOperationDone: workStampFields.markOperationDone,
    allowMaterialShortage: materialShortageOverrideSchema,
  })
  .refine(scrapReasonGiven, scrapReasonMessage);
export type OperationReportInput = z.infer<typeof operationReportSchema>;

// A forgotten day's attendance, registered afterwards: always closed.
export const createAttendanceSessionSchema = z.object({
  startedAt: z.string().datetime({ offset: true }),
  stoppedAt: z.string().datetime({ offset: true }),
  startReasonId: z.string().uuid().nullable().optional(),
  startNote: z.string().trim().max(500).nullable().optional(),
  stopReasonId: z.string().uuid().nullable().optional(),
  stopNote: z.string().trim().max(500).nullable().optional(),
});
export type CreateAttendanceSessionInput = z.infer<typeof createAttendanceSessionSchema>;

export const stampDayQuerySchema = z.object({ date: z.string().date() });
