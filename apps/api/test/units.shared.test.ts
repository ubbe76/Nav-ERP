import { describe, expect, it } from "vitest";
import {
  minutesPerUnitToSecondsPerUnit,
  minutesPerUnitToUnitsPerHour,
  roundUpToMultiple,
  runTimeInUnit,
  runTimeToMinutes,
  secondsPerUnitToMinutesPerUnit,
  enteredBasePrice,
  enteredBaseQuantity,
  enteredRestQuantity,
  toBasePrice,
  toBaseQuantity,
  toUnitPrice,
  toUnitQuantity,
  unitsPerHourToMinutesPerUnit,
} from "@navet/shared";

// Factor semantics: quantity_per_base = how many of the alternative unit one
// base unit equals (st article weighing 5 kg apiece → kg factor is 5).
describe("unit conversion helpers", () => {
  it("converts entered quantity to base quantity (500 kg @ factor 5 → 100 st)", () => {
    expect(toBaseQuantity(500, 5)).toBe(100);
  });

  it("converts base quantity to display quantity (100 st @ factor 5 → 500 kg)", () => {
    expect(toUnitQuantity(100, 5)).toBe(500);
  });

  it("converts prices in the opposite direction (12 kr/kg → 60 kr/st and back)", () => {
    expect(toBasePrice(12, 5)).toBe(60);
    expect(toUnitPrice(60, 5)).toBe(12);
  });

  it("keeps the stored base value for an entry that shows it, and converts anything else", () => {
    // 12,3456 st at 10 st/fp shows as 1,2346 fp — converted back it is 12,346.
    expect(toBaseQuantity(1.2346, 0.1)).toBe(12.346);
    expect(enteredBaseQuantity(1.2346, 0.1, 12.3456)).toBe(12.3456);
    expect(enteredBaseQuantity(1.3, 0.1, 12.3456)).toBe(13);
    // 245,8333 kr/st shows as 49,1667 kr/kg — converted back it is 245,8335.
    expect(toBasePrice(49.1667, 5)).toBe(245.8335);
    expect(enteredBasePrice(49.1667, 5, 245.8333)).toBe(245.8333);
    expect(enteredBasePrice(50, 5, 245.8333)).toBe(250);
    expect(enteredBaseQuantity(7, null, 7)).toBe(7);
  });

  it("receives or delivers exactly the rest when the entry is the rest as shown (IO-1024)", () => {
    // A 24 kg plate bought in st: 1/24 = 0,041667 st per kg. 1 st converted
    // back is 23,9998 kg — the order stood as Delvis mottagen for 0,0002 kg.
    const plate = "0.041667";
    expect(toBaseQuantity(1, plate)).toBe(23.9998);
    expect(enteredRestQuantity(1, plate, 24, 0)).toBe(24);
    // Two plates in two receipts: the first is converted, the second is the rest.
    expect(enteredRestQuantity(1, plate, 48, 0)).toBe(23.9998);
    expect(enteredRestQuantity(1, plate, 48, 23.9998)).toBe(24.0002);
    // Anything but the rest converts as before; float noise in the rest is rounded.
    expect(enteredRestQuantity(0.5, plate, 24, 0)).toBe(toBaseQuantity(0.5, plate));
    expect(enteredRestQuantity(0.3, null, 0.3, 0)).toBe(0.3);
    expect(enteredRestQuantity(0.1, null, 0.3, 0.2)).toBe(0.1);
  });

  it("treats factor 1, null and undefined as identity", () => {
    expect(toBaseQuantity(42.5, 1)).toBe(42.5);
    expect(toBaseQuantity(42.5, null)).toBe(42.5);
    expect(toUnitQuantity(42.5, undefined)).toBe(42.5);
    expect(toBasePrice(9.99, null)).toBe(9.99);
    expect(toUnitPrice(9.99, undefined)).toBe(9.99);
  });

  it("rounds to 4 decimals (the numeric(14,4) storage scale)", () => {
    // 1 st = 3 kg → 100 kg = 33.3333 st
    expect(toBaseQuantity(100, 3)).toBe(33.3333);
    // ...and back: honest rounding, not a fabricated exact round-trip.
    expect(toUnitQuantity(33.3333, 3)).toBe(99.9999);
  });

  it("accepts factors as strings (numeric columns come back as strings)", () => {
    expect(toBaseQuantity(500, "5")).toBe(100);
    expect(toUnitQuantity(100, "5.000000")).toBe(500);
    expect(toUnitPrice(60, "5")).toBe(12);
  });

  it("keeps kr/öre amounts exact through the round trip", () => {
    // 500 kg @ 12 kr/kg ⇒ stored 100 st @ 60 kr/st ⇒ row total 6000 exact.
    const baseQty = toBaseQuantity(500, 5);
    const basePrice = toBasePrice(12, 5);
    expect(baseQty * basePrice).toBe(6000);
    expect(toUnitQuantity(baseQty, 5)).toBe(500);
    expect(toUnitPrice(basePrice, 5)).toBe(12);
  });
});

// operation_time_unit — runTimePerUnit is always stored/returned in minutes
// per unit; st/h is a pure display preference converted at the edges.
describe("operation time-unit conversion helpers", () => {
  it("converts units per hour to minutes per unit, rounded to 8 decimals (0218)", () => {
    // 7 st/h = 60/7 = 8.571428... min/st
    expect(unitsPerHourToMinutesPerUnit(7)).toBe(8.57142857);
  });

  it("converts minutes per unit to units per hour: the shortest that converts back, else 2 decimals", () => {
    expect(minutesPerUnitToUnitsPerHour(8.57142857)).toBe(7);
    // A value stored with 4 decimals before 0218 still shows as 7.
    expect(minutesPerUnitToUnitsPerHour(8.5714)).toBe(7);
  });

  it("round-trips 7 st/h → 8.57142857 min/st → 7 st/h", () => {
    const minutesPerUnit = unitsPerHourToMinutesPerUnit(7);
    expect(minutesPerUnit).toBe(8.57142857);
    expect(minutesPerUnitToUnitsPerHour(minutesPerUnit)).toBe(7);
  });

  it("converts seconds per unit to minutes (8 decimals) and back (2 decimals)", () => {
    expect(secondsPerUnitToMinutesPerUnit(30)).toBe(0.5);
    expect(secondsPerUnitToMinutesPerUnit(7)).toBe(0.11666667);
    expect(minutesPerUnitToSecondsPerUnit(0.11666667)).toBe(7);
    expect(minutesPerUnitToSecondsPerUnit(1.5)).toBe(90);
    // 0 is a valid run time in seconds, unlike st/h.
    expect(secondsPerUnitToMinutesPerUnit(0)).toBe(0);
    expect(minutesPerUnitToSecondsPerUnit(0)).toBe(0);
  });

  it("round-trips typed seconds unchanged — 7 s, 0,5 s and 12,25 s", () => {
    for (const seconds of [7, 0.5, 12.25]) {
      expect(minutesPerUnitToSecondsPerUnit(secondsPerUnitToMinutesPerUnit(seconds))).toBe(seconds);
    }
  });

  it("runTimeInUnit / runTimeToMinutes cover all three display units", () => {
    expect(runTimeInUnit(2, "minutes_per_unit")).toBe(2);
    expect(runTimeInUnit(2, "seconds_per_unit")).toBe(120);
    expect(runTimeInUnit(8.57142857, "units_per_hour")).toBe(7);
    expect(runTimeToMinutes(2, "minutes_per_unit")).toBe(2);
    expect(runTimeToMinutes(45, "seconds_per_unit")).toBe(0.75);
    expect(runTimeToMinutes(7, "units_per_hour")).toBe(8.57142857);
  });
});

// articles.rounding (Avrundning) — order rows and proposals are rounded UP to
// the nearest multiple of the step, in the article's base unit.
describe("roundUpToMultiple", () => {
  it("rounds up to whole units with step 1", () => {
    expect(roundUpToMultiple(2.3, 1)).toBe(3);
    expect(roundUpToMultiple(3, 1)).toBe(3);
  });

  it("rounds up to the nearest multiple of 5", () => {
    expect(roundUpToMultiple(21, 5)).toBe(25);
    expect(roundUpToMultiple(25, 5)).toBe(25);
    expect(roundUpToMultiple(0.5, 5)).toBe(5);
  });

  it("accepts fractional steps (a 7.38 kg bar) and rounds to 4 decimals", () => {
    expect(roundUpToMultiple(1.1, 0.25)).toBe(1.25);
    expect(roundUpToMultiple(100, 7.38)).toBe(103.32);
  });

  it("leaves the quantity untouched without a usable step", () => {
    expect(roundUpToMultiple(2.3, null)).toBe(2.3);
    expect(roundUpToMultiple(2.3, undefined)).toBe(2.3);
    expect(roundUpToMultiple(2.3, 0)).toBe(2.3);
    expect(roundUpToMultiple(2.3, -5)).toBe(2.3);
    expect(roundUpToMultiple(2.3, "")).toBe(2.3);
  });

  it("accepts the step as the numeric string the database returns", () => {
    expect(roundUpToMultiple(12, "5.000")).toBe(15);
  });

  it("never rounds a zero or negative quantity up", () => {
    expect(roundUpToMultiple(0, 5)).toBe(0);
  });

  it("guards against float noise pushing the quotient to the next multiple", () => {
    // 0.1 + 0.2 = 0.30000000000000004 — without the epsilon guard the quotient
    // 1.0000000000000002 would ceil to 2 multiples.
    expect(roundUpToMultiple(0.1 + 0.2, 0.3)).toBeCloseTo(0.3, 9);
  });
});
