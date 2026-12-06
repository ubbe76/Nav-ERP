import { describe, expect, it } from "vitest";
import {
  operationReportRequest,
  reportNotice,
  singleMatch,
  suggestsDone,
  undoReportPath,
  type OperationReportFields,
} from "../../web/lib/operationReport";
import type { TerminalOperation } from "../../web/lib/types";

// Rapportera (Tillverkning → Rapportera, 2026-11-24): the page's pure rules —
// when Operationen är klar starts ticked, what Enter/a scan opens, and the
// notice after a report.

function row(over: Partial<TerminalOperation> = {}): TerminalOperation {
  return {
    operationId: crypto.randomUUID(),
    manufacturingOrderId: crypto.randomUUID(),
    orderNumber: "TO-1001",
    articleNumber: "3001",
    articleName: "Diskbänk",
    sequenceNo: 10,
    description: "Svets",
    workCenterId: crypto.randomUUID(),
    workCenterCode: "120",
    workCenterName: "Svets",
    orderQuantity: "10",
    quantityCompleted: "4",
    quantityScrapped: "1",
    dueDate: null,
    plannedStartDate: null,
    plannedEndDate: null,
    runPosition: null,
    readiness: "ready",
    available: "10",
    materials: [],
    packingInstructions: null,
    ...over,
  };
}

describe("Rapportera — the page's rules", () => {
  it("ticks Operationen är klar when this report's OK reaches the order quantity", () => {
    // 4 of 10 OK: 6 more completes it, 5 does not; scrapped never counts.
    expect(suggestsDone(row(), "6")).toBe(true);
    expect(suggestsDone(row(), "7")).toBe(true);
    expect(suggestsDone(row(), "5")).toBe(false);
    expect(suggestsDone(row(), "")).toBe(false);
    expect(suggestsDone(row(), "0")).toBe(false);
    expect(suggestsDone(row(), "abc")).toBe(false);
    // Decimals in four places, as the quantities are kept.
    expect(suggestsDone(row({ orderQuantity: "0.3", quantityCompleted: "0.1" }), "0.2")).toBe(true);
  });

  it("opens straight away only when the search leaves one operation", () => {
    const one = row();
    expect(singleMatch([one])).toBe(one);
    expect(singleMatch([])).toBeNull();
    expect(singleMatch([one, row()])).toBeNull();
  });

  it("says what was reported and what it did", () => {
    const base = {
      orderNumber: "TO-1001",
      sequenceNo: 20,
      employeeName: "Anna Exempel",
      minutes: 90,
      quantityOk: 0,
      quantityScrapped: 0,
      markedDone: false,
      received: 0,
      orderCompleted: false,
    };
    expect(reportNotice(base)).toBe("Rapporterat på TO-1001 op 20: 1:30 för Anna Exempel.");
    expect(reportNotice({ ...base, quantityOk: 5, quantityScrapped: 1.5, markedDone: true })).toBe(
      "Rapporterat på TO-1001 op 20: 1:30 för Anna Exempel, 5 st OK, 1,5 st kasserat. Operationen är klar."
    );
    expect(
      reportNotice({ ...base, quantityOk: 2, received: 2, orderCompleted: true, markedDone: true, receivedSerialNumbers: ["S-1", "S-2"] })
    ).toBe("Rapporterat på TO-1001 op 20: 1:30 för Anna Exempel, 2 st OK. 2 st levererades in i lager. Serienummer: S-1, S-2. Ordern är klar.");
  });
});

describe("Rapportera — the request (desktop and the mobile part)", () => {
  const OP = "11111111-1111-4111-8111-111111111111";
  const EMP = "22222222-2222-4222-8222-222222222222";
  const REASON = "33333333-3333-4333-8333-333333333333";
  const employees = [{ id: EMP, name: "Anna Exempel" }];
  const fields = (over: Partial<OperationReportFields> = {}): OperationReportFields => ({
    employeeId: EMP,
    date: "2026-12-04",
    hours: "1:30",
    kind: "",
    note: "",
    quantityOk: "5",
    quantityScrapped: "",
    scrapReasonId: "",
    scrapReason: "",
    markDone: false,
    ...over,
  });
  const plain = { employees, timeKindSplit: false, reasonRegister: false };

  it("asks for what is missing, in the form's order", () => {
    expect(operationReportRequest(OP, fields({ employeeId: "" }), plain)).toEqual({ error: "Välj anställd" });
    expect(operationReportRequest(OP, fields({ date: "" }), plain)).toEqual({ error: "Ange datum" });
    expect(operationReportRequest(OP, fields({ hours: "4,5" }), plain)).toEqual({ error: expect.stringMatching(/^Tid: Skriv tiden som tt:mm/) });
    expect(operationReportRequest(OP, fields({ hours: "0:00" }), plain)).toEqual({ error: "Ange en tid större än 0:00." });
    expect(operationReportRequest(OP, fields({ quantityScrapped: "1" }), plain)).toEqual({
      error: "Ange en kassationsorsak när kasserat antal är större än 0",
    });
    expect(operationReportRequest(OP, fields({ quantityScrapped: "1", scrapReason: "x" }), { ...plain, reasonRegister: true })).toEqual({
      error: "Välj en orsak när kasserat antal är större än 0",
    });
  });

  it("sends the body the API takes and sums up what was sent", () => {
    const request = operationReportRequest(OP, fields({ note: "  arbetslapp ", markDone: true }), plain);
    expect(request).toEqual({
      body: {
        moOperationId: OP,
        employeeId: EMP,
        date: "2026-12-04",
        hours: 1.5,
        note: "arbetslapp",
        quantityOk: 5,
        quantityScrapped: 0,
        markOperationDone: true,
      },
      summary: { employeeName: "Anna Exempel", minutes: 90, quantityOk: 5, quantityScrapped: 0, markedDone: true },
    });
  });

  it("sends Typ only with the split on, and the reason the installation asks for", () => {
    const split = operationReportRequest(OP, fields({ kind: "setup" }), { ...plain, timeKindSplit: true });
    expect("body" in split && split.body.kind).toBe("setup");
    const notSplit = operationReportRequest(OP, fields({ kind: "setup" }), plain);
    expect("body" in notSplit && "kind" in notSplit.body).toBe(false);
    const register = operationReportRequest(OP, fields({ quantityOk: "", quantityScrapped: "2", scrapReasonId: REASON, scrapReason: " repa " }), {
      ...plain,
      reasonRegister: true,
    });
    expect("body" in register && register.body).toMatchObject({ quantityOk: 0, quantityScrapped: 2, scrapReasonId: REASON, scrapReason: "repa" });
    // Nothing scrapped: no reason id, even when one is picked.
    const noScrap = operationReportRequest(OP, fields({ scrapReasonId: REASON }), { ...plain, reasonRegister: true });
    expect("body" in noScrap && "scrapReasonId" in noScrap.body).toBe(false);
  });

  it("undoes a report on its order", () => {
    expect(undoReportPath("o1", "r1")).toBe("/api/v1/manufacturing-orders/o1/reports/r1/undo");
  });
});
