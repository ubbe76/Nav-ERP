import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ESTIMATE_CONFIGURE,
  ESTIMATE_NO_DATE,
  ESTIMATE_PICK_CUSTOMER,
  estimateErrorLine,
  estimateKey,
  estimateLine,
} from "../../web/lib/deliveryTimeBox.js";
import {
  appliedDateText,
  chosenPromise,
  chosenWish,
  defaultLockPlans,
  LOCK_MARGIN_DAYS,
  promiseHeadline,
  promiseLimitText,
  rowPromiseText,
  wishLine,
  type DeliveryTimeCheckRequest,
} from "../../web/lib/deliveryTimeCheck.js";
import type { DeliveryTimeCheckResult, DtcPromise, DtcRowPromise } from "../../web/lib/types.js";

// The Leveranstid box (Ny offert / Ny kundorder): the key, the texts and
// guards on the hook and the component.

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

const request = (over: Partial<DeliveryTimeCheckRequest> = {}): DeliveryTimeCheckRequest => ({
  customerId: "c1",
  rows: [
    { articleId: "a1", quantity: 2 },
    { articleId: "a2", quantity: 5, configuration: { selection: { width: 600, color: "vit" } } },
  ],
  ...over,
});
const result = (over: Partial<DeliveryTimeCheckResult> = {}): DeliveryTimeCheckResult => ({
  shipDate: "2026-12-10",
  deliveryDate: "2026-12-12",
  rows: [],
  notes: [],
  ...over,
});

describe("estimateKey", () => {
  it("is empty without a request", () => {
    expect(estimateKey(null)).toBe("");
  });
  it("is stable against row order, whitespace and selection key order", () => {
    const a = estimateKey(request());
    const b = estimateKey({
      customerId: " c1 ",
      rows: [
        { articleId: "a2 ", quantity: 5, configuration: { selection: { color: " vit", width: 600 } } },
        { articleId: "a1", quantity: 2 },
      ],
    });
    expect(b).toBe(a);
  });
  it("changes with quantity, customer and configuration", () => {
    const base = estimateKey(request());
    expect(estimateKey(request({ rows: [{ articleId: "a1", quantity: 3 }, request().rows![1]!] }))).not.toBe(base);
    expect(estimateKey(request({ customerId: "c2" }))).not.toBe(base);
    expect(estimateKey(request({ customerId: undefined }))).not.toBe(base);
    // Håller / Håller inte: the order's date and a row's own date count too.
    expect(estimateKey(request({ promisedDate: "2026-12-18" }))).not.toBe(base);
    expect(estimateKey(request({ rows: [{ articleId: "a1", quantity: 2, promisedDate: "2026-12-18" }, request().rows![1]!] }))).not.toBe(base);
    expect(
      estimateKey(request({ rows: [request().rows![0]!, { articleId: "a2", quantity: 5, configuration: { selection: { width: 800, color: "vit" } } }] }))
    ).not.toBe(base);
  });
});

describe("estimateLine", () => {
  it("shows delivery and shipping with a customer", () => {
    expect(estimateLine(result(), true)).toEqual({
      text: "Tidigast leverans 12 dec (avsändning 10 dec)",
      alternative: null,
      date: "2026-12-12",
      verdict: null,
      limit: null,
      wish: null,
      useLabel: "Använd datumet",
    });
  });
  it("shows only shipping without a customer", () => {
    const l = estimateLine(result({ deliveryDate: "2026-12-10" }), false);
    expect(l.text).toBe("Tidigast avsändning 10 dec");
    expect(l.date).toBe("2026-12-10");
  });
  it("adds the alternatives summary", () => {
    const l = estimateLine(result({ usesAlternatives: true, ordinaryDeliveryDate: "2026-12-20" }), true);
    expect(l.alternative).toBe("Leverans 12 dec med alternativa resurser (ordinarie: 20 dec)");
    const none = estimateLine(result({ usesAlternatives: true, ordinaryDeliveryDate: null }), true);
    expect(none.alternative).toContain("ordinarie resurser ger inget datum inom två år");
  });
  it("says so when no day is found", () => {
    expect(estimateLine(result({ shipDate: null, deliveryDate: null }), true)).toEqual({
      text: ESTIMATE_NO_DATE,
      alternative: null,
      date: null,
      verdict: null,
      limit: null,
      wish: null,
      useLabel: "Använd datumet",
    });
    expect(ESTIMATE_NO_DATE).toBe("Ingen leveransdag inom två år");
  });
  it("turns configuration-required into a hint", () => {
    expect(estimateErrorLine("configuration-required", "x")).toBe(ESTIMATE_CONFIGURE);
    expect(ESTIMATE_CONFIGURE).toBe("Konfigurera raden för att se leveranstiden");
    expect(estimateErrorLine(undefined, "Boom")).toBe("Boom");
  });
});

// Leveranstid mot kundens datum (2026-12-12): the texts the box, the dialog
// and the page show — quoted by the manual (Leveranstidskontroll).
const rowPromise = (over: Partial<DtcRowPromise> = {}): DtcRowPromise => ({
  key: "r1",
  date: "2026-12-18",
  earliest: "2026-12-12",
  holds: true,
  marginDays: 4,
  daysLate: null,
  limitStep: null,
  ...over,
});
const promise = (rows: DtcRowPromise[], over: Partial<DtcPromise> = {}): DtcPromise => {
  const late = rows.filter((r) => !r.holds);
  const dates = new Set(rows.map((r) => r.date));
  return {
    date: dates.size === 1 ? rows[0]!.date : null,
    holds: late.length === 0,
    marginDays: late.length === 0 ? Math.min(...rows.map((r) => r.marginDays!)) : null,
    daysLate: late.length === 0 || late.some((r) => r.daysLate === null) ? null : Math.max(...late.map((r) => r.daysLate!)),
    lateRows: late.length,
    rows,
    ...over,
  };
};

describe("Håller / Håller inte", () => {
  it("the order's headline against a common date", () => {
    expect(promiseHeadline(promise([rowPromise()]))).toBe("Håller 18 dec · tidigast 12 dec, 4 arbetsdagars marginal");
    expect(promiseHeadline(promise([rowPromise({ marginDays: 1, earliest: "2026-12-17" })]))).toBe(
      "Håller 18 dec · tidigast 17 dec, 1 arbetsdags marginal"
    );
    expect(promiseHeadline(promise([rowPromise({ marginDays: 0, earliest: "2026-12-18" })]))).toBe("Håller precis 18 dec");
    expect(promiseHeadline(promise([rowPromise({ holds: false, earliest: "2026-12-23", marginDays: null, daysLate: 3 })]))).toBe(
      "Håller inte 18 dec · tidigast 23 dec, 3 arbetsdagar sent"
    );
    expect(promiseHeadline(promise([rowPromise({ holds: false, earliest: "2026-12-21", marginDays: null, daysLate: 1 })]))).toBe(
      "Håller inte 18 dec · tidigast 21 dec, 1 arbetsdag sent"
    );
    expect(promiseHeadline(promise([rowPromise({ holds: false, earliest: null, marginDays: null, daysLate: null })]))).toBe(
      "Håller inte 18 dec · ingen leveransdag inom två år"
    );
    expect(promiseHeadline(promise([rowPromise()]), true)).toBe(
      "Håller 18 dec med alternativa resurser · tidigast 12 dec, 4 arbetsdagars marginal"
    );
  });

  it("rows with different dates", () => {
    const own = rowPromise({ key: "r2", date: "2026-12-30", marginDays: 9 });
    expect(promiseHeadline(promise([rowPromise({ marginDays: 2 }), own]))).toBe("Alla rader håller sina leveransdatum · minst 2 arbetsdagars marginal");
    expect(promiseHeadline(promise([rowPromise({ marginDays: 0 }), own]))).toBe("Alla rader håller sina leveransdatum");
    const late = rowPromise({ holds: false, marginDays: null, daysLate: 2, earliest: "2026-12-22" });
    expect(promiseHeadline(promise([late, own]))).toBe("1 rad håller inte sitt leveransdatum · upp till 2 arbetsdagar sent");
    expect(promiseHeadline(promise([late, { ...own, holds: false, marginDays: null, daysLate: null, earliest: null }]))).toBe(
      "2 rader håller inte sina leveransdatum"
    );
  });

  it("one row's verdict", () => {
    expect(rowPromiseText(rowPromise())).toBe("Håller 18 dec, 4 arbetsdagars marginal");
    expect(rowPromiseText(rowPromise({ marginDays: 0 }))).toBe("Håller precis 18 dec");
    expect(rowPromiseText(rowPromise({ holds: false, marginDays: null, daysLate: 3 }))).toBe("Håller inte 18 dec, 3 arbetsdagar sent");
    expect(rowPromiseText(rowPromise({ holds: false, marginDays: null, daysLate: null, earliest: null }))).toBe("Håller inte 18 dec");
  });

  const chainRow = {
    key: "r1",
    articleId: "a1",
    articleNumber: "1001",
    quantity: 2,
    readyDate: "2026-12-22",
    notes: [],
    chain: [
      { kind: "purchase" as const, articleNumber: "PL3", quantity: 10, date: "2026-12-15", supplierName: "Plåt AB", leadTimeDays: 5 },
      {
        kind: "operation" as const,
        articleNumber: "1001",
        quantity: 2,
        sequenceNo: 10,
        description: "Bocka",
        workCenterCode: "110",
        workCenterName: "Kantpress",
        fromDate: "2026-12-21",
        toDate: "2026-12-22",
        days: [],
        date: "2026-12-22",
      },
    ],
  };

  it("the box: the verdict, Begränsas av and the button", () => {
    const late = result({
      deliveryDate: "2026-12-23",
      rows: [chainRow],
      promise: promise([rowPromise({ holds: false, earliest: "2026-12-23", marginDays: null, daysLate: 3, limitStep: 1 })]),
    });
    expect(estimateLine(late, true)).toEqual({
      text: "Håller inte 18 dec · tidigast 23 dec, 3 arbetsdagar sent",
      alternative: null,
      date: "2026-12-23",
      verdict: "late",
      limit: "Begränsas av: 1001 op 10 Bocka — Kantpress (110), 21–22 dec, klar 2026-12-22",
      wish: null,
      useLabel: "Använd 23 dec",
    });
    // A date that holds needs no button.
    expect(estimateLine(result({ promise: promise([rowPromise()]) }), true)).toMatchObject({ verdict: "holds", limit: null, useLabel: null });
    // Without a customer no verdict even if one came back.
    expect(estimateLine(result({ promise: promise([rowPromise()]) }), false).verdict).toBeNull();
    expect(ESTIMATE_PICK_CUSTOMER).toBe("Välj kund för att jämföra med leveransdatumet");
  });

  it("Begränsas av names the material when that is the step", () => {
    const late = result({
      rows: [chainRow],
      promise: promise([rowPromise({ holds: false, earliest: "2026-12-23", marginDays: null, daysLate: 3, limitStep: 0 })]),
    });
    expect(promiseLimitText(late)).toBe("Begränsas av: Köps 10 PL3 — ankomst 2026-12-15 (Plåt AB, ledtid 5 dagar)");
    expect(promiseLimitText(result({ promise: promise([rowPromise()]) }))).toBeNull();
  });

  it("the dialog's choice of resources picks the verdict", () => {
    const alt = result({ usesAlternatives: true, promise: promise([rowPromise()]), ordinaryPromise: promise([rowPromise({ holds: false, marginDays: null, daysLate: 2 })]) });
    expect(chosenPromise(alt, true)!.holds).toBe(true);
    expect(chosenPromise(alt, false)!.holds).toBe(false);
    expect(chosenPromise(result(), true)).toBeNull();
  });
});

describe("source guards", () => {
  const hook = read("../../web/lib/useDeliveryTimeEstimate.ts");
  const box = read("../../web/components/sales/DeliveryTimeBox.tsx");
  const form = read("../../web/components/sales/NewQuoteForm.tsx");

  it("the hook waits 800 ms, uses a request sequence and pauses when hidden", () => {
    expect(hook).toContain("ESTIMATE_DELAY_MS = 800");
    expect(hook).toMatch(/setTimeout\([\s\S]*ESTIMATE_DELAY_MS\)/);
    expect(hook).toMatch(/seq\.current === mySeq/);
    expect(hook).toContain('document.visibilityState === "visible"');
    expect(hook).toContain("visibilitychange");
  });
  it("the only request is the existing delivery-time check", () => {
    for (const src of [hook, box]) {
      expect(src).not.toMatch(/\bfetch\(/);
      expect(src).not.toContain("apiFetch");
      expect(src).not.toContain("applyDeliveryTime");
    }
    expect(hook).toContain("runDeliveryTimeCheck(");
  });
  it("the box writes a date only through the click on Använd datumet", () => {
    expect(box).not.toMatch(/useEffect/);
    expect(box).not.toMatch(/onUseDate\([^)]*\)\s*;?\s*\n\s*\}, \[/);
    const calls = box.match(/onUseDate\(/g) ?? [];
    // button click + the dialog's own "Använd datumet"; both user clicks
    expect(calls.length).toBe(2);
    expect(box).toContain('useCan()');
    expect(box).toContain('["forsaljning", "tillverkning"]');
  });
  it("the form sets the date as touched and has no request without valid rows", () => {
    expect(form).toContain("<DeliveryTimeBox");
    expect(form).toContain("checkRows.length > 0 ? checkRequest : null");
  });
  it("the form answers only against a date someone set, never the delivery-day suggestion", () => {
    expect(form).toContain('const promisedSet = (dateTouched || requestedDeliveryDate !== "") && expectedDeliveryDate !== "";');
    expect(form).toContain("...(promisedSet ? { promisedDate: expectedDeliveryDate } : {}),");
    expect(form).toContain("perRowDates && r.deliveryDate ? { promisedDate: r.deliveryDate } : {}");
  });
});

// Ordrarna mot datumet (leveranstid mot datum, etapp 2, beslut B2 b): Lås
// dagarna is ticked unless the order keeps a date it holds with more than
// two working days to spare.
describe("Ordrarna mot datumet — the defaults", () => {
  const verdict = (over: Partial<DtcPromise> = {}): DtcPromise => ({ date: "2026-12-18", holds: true, marginDays: 4, daysLate: null, lateRows: 0, rows: [], ...over });
  it("Lås dagarna: off only for a kept date with a margin above two working days", () => {
    expect(LOCK_MARGIN_DAYS).toBe(2);
    expect(defaultLockPlans(verdict(), false)).toBe(false);
    expect(defaultLockPlans(verdict({ marginDays: 3 }), false)).toBe(false);
    expect(defaultLockPlans(verdict({ marginDays: 2 }), false)).toBe(true);
    expect(defaultLockPlans(verdict({ marginDays: 0 }), false)).toBe(true);
    // Setting the order's date (the earliest), a date that does not hold, no date.
    expect(defaultLockPlans(verdict(), true)).toBe(true);
    expect(defaultLockPlans(verdict({ holds: false, marginDays: null, daysLate: 3 }), false)).toBe(true);
    expect(defaultLockPlans(null, false)).toBe(true);
    expect(defaultLockPlans(undefined, false)).toBe(true);
  });
  it("the reservation's result says whether the date was written or kept", () => {
    expect(appliedDateText({ deliveryDate: "2026-12-12", deliveryDateSet: true })).toBe("Leveransdatum satt till 2026-12-12.");
    // An older API without the flag set the date.
    expect(appliedDateText({ deliveryDate: "2026-12-12" })).toBe("Leveransdatum satt till 2026-12-12.");
    expect(appliedDateText({ deliveryDate: "2026-12-12", deliveryDateSet: false })).toBe("Orderns leveransdatum behålls.");
  });
  it("both dialogs send the choices and default them from the verdict", () => {
    const dialog = read("../../web/components/sales/DeliveryTimeCheckDialog.tsx");
    expect(dialog).toContain("setDeliveryDate: dates.setDeliveryDate");
    expect(dialog).toContain("lockPlans: dates.lockPlans");
    expect(dialog).toContain("defaultLockPlans(promise, setDate)");
    // Sätt orderns leveransdatum: ticked when the date does not hold.
    expect(dialog).toContain("setDateChoice ?? !promise.holds");
    const supply = read("../../web/components/sales/SupplyDialog.tsx");
    expect(supply).toContain("defaultLockPlans(preview?.promise, setDate)");
    expect(supply).toContain("promiseHeadline(preview.promise, preview.usesAlternatives)");
  });
});

// Önskat leveransdatum (etapp 3): the check answers against Leveransdatum and
// says on its own line whether the customer's wish holds.
describe("Kundens önskade datum — the wish line", () => {
  const form = read("../../web/components/sales/NewQuoteForm.tsx");
  it("one common wish: holds, holds precisely, late, no day", () => {
    expect(wishLine(promise([rowPromise({ date: "2026-12-14", marginDays: 2 })]))).toBe("Kundens önskade datum 14 dec håller · 2 arbetsdagars marginal");
    expect(wishLine(promise([rowPromise({ date: "2026-12-12", marginDays: 0 })]))).toBe("Kundens önskade datum 12 dec håller precis");
    expect(wishLine(promise([rowPromise({ date: "2026-12-09", holds: false, marginDays: null, daysLate: 3 })]))).toBe(
      "Kundens önskade datum 9 dec håller inte · 3 arbetsdagar sent"
    );
    expect(wishLine(promise([rowPromise({ date: "2026-12-09", earliest: null, holds: false, marginDays: null, daysLate: null })]))).toBe(
      "Kundens önskade datum 9 dec håller inte · ingen leveransdag inom två år"
    );
  });
  it("rows with their own wishes", () => {
    expect(wishLine(promise([rowPromise(), rowPromise({ key: "r2", date: "2026-12-20" })]))).toBe("Kundens önskade datum håller på alla rader");
    expect(
      wishLine(promise([rowPromise(), rowPromise({ key: "r2", date: "2026-12-10", holds: false, marginDays: null, daysLate: 1 })]))
    ).toBe("Kundens önskade datum håller inte på 1 rad");
  });
  it("follows the chosen resources and reaches the box", () => {
    const wish = promise([rowPromise({ date: "2026-12-09", holds: false, marginDays: null, daysLate: 3 })]);
    const ordinaryWish = promise([rowPromise({ date: "2026-12-09", holds: false, marginDays: null, daysLate: 5 })]);
    const r = result({ usesAlternatives: true, ordinaryDeliveryDate: "2026-12-20", wish, ordinaryWish });
    expect(chosenWish(r)).toBe(wish);
    expect(chosenWish(r, false)).toBe(ordinaryWish);
    expect(chosenWish(result())).toBeNull();
    expect(estimateLine(result({ promise: promise([rowPromise()]), wish }), true).wish).toBe("Kundens önskade datum 9 dec håller inte · 3 arbetsdagar sent");
    // Without a customer there is no wish to show.
    expect(estimateLine(result({ wish }), false).wish).toBeNull();
  });
  it("the key changes with the wish", () => {
    expect(estimateKey(request({ requestedDate: "2026-12-09" }))).not.toBe(estimateKey(request()));
  });
  it("the form sends the wish and Skapa det som saknas shows it", () => {
    expect(form).toContain("...(requestedDeliveryDate ? { requestedDate: requestedDeliveryDate } : {}),");
    expect(form).toContain("requestedDeliveryDate: requestedDeliveryDate || undefined,");
    const supply = read("../../web/components/sales/SupplyDialog.tsx");
    expect(supply).toContain("wishLine(preview.wish)");
    expect(read("../../web/components/sales/DeliveryTimeCheckResult.tsx")).toContain("wishLine(wish)");
  });
});
