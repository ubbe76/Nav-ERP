import { describe, expect, it } from "vitest";
import {
  MY_STATIONS,
  canStartWork,
  ownStamps,
  presenceOf,
  stationQuery,
  toggleChoice,
} from "../../web/lib/mobileStamp";
import { findEmployeeByNumber, openedOnEarlierDay } from "../../web/lib/terminalOperations";
import { stampOutRequest } from "../../web/lib/stampSessions";
import type { AttendanceSession, StampSession } from "../../web/lib/types";

// Stämpla in the mobile part (the user, 2026-12-06): the stamp terminal's
// work on a phone, only for an employee who is present. The rules it shares
// with the terminal (the number, the forgotten attendance, Stämpla ut's
// check and body) live once, in the terminal's own files.

const NOW = Date.parse("2026-12-06T09:30:00Z"); // 10:30 in Stockholm

function attendance(employeeId: string, startedAt: string, stoppedAt: string | null = null): AttendanceSession {
  return { id: `a-${employeeId}-${startedAt}`, employeeId, employeeName: "N", employeeNumber: "1", startedAt, stoppedAt };
}

function stamp(id: string, employeeId: string, startedAt: string): StampSession {
  return {
    id,
    employeeId,
    employeeName: "N",
    employeeNumber: "1",
    moOperationId: `op-${id}`,
    manufacturingOrderId: "mo",
    manufacturingOrderNumber: "TO-1",
    operationSequenceNo: 10,
    workCenterName: "Svets",
    articleName: "Lockarm",
    startedAt,
    stoppedAt: null,
    kind: null,
    workCenterId: null,
    pausedAt: null,
    pausedSeconds: "0",
    timeReportId: null,
    packingInstructions: null,
    orderQuantity: "30",
    operationQuantityCompleted: null,
    operationQuantityScrapped: "0",
  } as StampSession;
}

describe("presenceOf", () => {
  it("is present with an attendance opened today (Stockholm)", () => {
    // 00:30 Stockholm on the 6th is still the 5th in UTC.
    const started = "2026-12-05T23:30:00Z";
    expect(presenceOf([attendance("e1", started)], "e1", NOW)).toEqual({ kind: "present", startedAt: started });
  });

  it("is forgotten with an attendance still open since an earlier day", () => {
    const started = "2026-12-05T06:00:00Z";
    expect(presenceOf([attendance("e1", started)], "e1", NOW)).toEqual({ kind: "forgotten", startedAt: started });
  });

  it("is absent without an open attendance of the employee's own", () => {
    expect(presenceOf([], "e1", NOW)).toEqual({ kind: "absent" });
    expect(presenceOf([attendance("e2", "2026-12-06T06:00:00Z")], "e1", NOW)).toEqual({ kind: "absent" });
    expect(presenceOf([attendance("e1", "2026-12-06T06:00:00Z", "2026-12-06T08:00:00Z")], "e1", NOW)).toEqual({ kind: "absent" });
  });
});

describe("the employee's work", () => {
  it("lists only their own open stamps, oldest first", () => {
    const rows = [stamp("b", "e1", "2026-12-06T08:00:00Z"), stamp("x", "e2", "2026-12-06T07:00:00Z"), stamp("a", "e1", "2026-12-06T07:30:00Z")];
    expect(ownStamps(rows, "e1").map((s) => s.id)).toEqual(["a", "b"]);
  });

  it("starts more work only with several stamps allowed or none open (the terminal's rule)", () => {
    expect(canStartWork(false, 0)).toBe(true);
    expect(canStartWork(false, 1)).toBe(false);
    expect(canStartWork(true, 3)).toBe(true);
  });

  it("checks several operations, or one at a time without several stamps", () => {
    expect(toggleChoice(["a"], "b", true)).toEqual(["a", "b"]);
    expect(toggleChoice(["a", "b"], "a", true)).toEqual(["b"]);
    expect(toggleChoice(["a"], "b", false)).toEqual(["b"]);
    expect(toggleChoice(["b"], "b", false)).toEqual([]);
  });

  it("asks the operation list for the chosen stations", () => {
    expect(stationQuery(MY_STATIONS, ["s1", "s2"])).toBe("?workCenterIds=s1,s2");
    expect(stationQuery(MY_STATIONS, [])).toBe("");
    expect(stationQuery("", ["s1"])).toBe("");
    expect(stationQuery("s3", ["s1"])).toBe("?workCenterIds=s3");
  });
});

describe("the rules shared with the terminal", () => {
  it("finds the employee by the number as written or by its digits", () => {
    const employees = [{ employeeNumber: "A-107" }, { employeeNumber: "12" }];
    expect(findEmployeeByNumber(employees, "107")).toBe(employees[0]);
    expect(findEmployeeByNumber(employees, "A-107")).toBe(employees[0]);
    expect(findEmployeeByNumber(employees, "12")).toBe(employees[1]);
    expect(findEmployeeByNumber(employees, "1")).toBeUndefined();
  });

  it("tells an attendance opened on an earlier Stockholm day", () => {
    expect(openedOnEarlierDay("2026-12-05T22:59:00Z", NOW)).toBe(true); // 23:59 the 5th
    expect(openedOnEarlierDay("2026-12-05T23:00:00Z", NOW)).toBe(false); // 00:00 the 6th
    expect(openedOnEarlierDay("not a date", NOW)).toBe(false);
  });

  it("checks Stämpla ut's scrap reason and builds its body", () => {
    const fields = { quantityOk: "5", quantityScrapped: "", scrapReasonId: "", scrapReason: "", note: "  ", markDone: false };
    expect(stampOutRequest(fields, { scrapReasonRegister: true })).toEqual({
      body: { note: undefined, quantityOk: 5, quantityScrapped: 0, scrapReason: undefined, markOperationDone: false, allowMaterialShortage: false },
    });
    const scrapped = { ...fields, quantityScrapped: "2" };
    expect(stampOutRequest(scrapped, { scrapReasonRegister: true })).toEqual({ error: "Välj en orsak när kasserat antal är större än 0." });
    expect(stampOutRequest(scrapped, { scrapReasonRegister: false })).toEqual({
      error: "Ange en kassationsorsak när kasserat antal är större än 0.",
    });
    expect(stampOutRequest({ ...scrapped, scrapReasonId: "r1", scrapReason: "Repa", markDone: true }, { scrapReasonRegister: true, allowMaterialShortage: true })).toEqual({
      body: {
        note: undefined,
        quantityOk: 5,
        quantityScrapped: 2,
        scrapReasonId: "r1",
        scrapReason: "Repa",
        markOperationDone: true,
        allowMaterialShortage: true,
      },
    });
  });
});
