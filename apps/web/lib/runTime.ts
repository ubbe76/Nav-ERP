import { formatRunMinutes } from "./format";
import { minutesPerUnitToSecondsPerUnit, minutesPerUnitToUnitsPerHour } from "./units";

export type OperationTimeUnit = "minutes_per_unit" | "seconds_per_unit" | "units_per_hour";

// Tid/enhet and Cykeltid are always stored/returned in minutes per unit — the
// per-operation timeUnit is a pure display preference. Guard: 0 (or less) has
// no meaningful st/h conversion, so it always renders in minutes. The
// beredning (BeredningView) and Resursens operationer show it this way.
export function formatRunTime(minutesText: string, timeUnit: OperationTimeUnit): string {
  const minutes = Number(minutesText);
  if (timeUnit === "units_per_hour" && minutes > 0) {
    return `${minutesPerUnitToUnitsPerHour(minutes).toLocaleString("sv-SE")} st/h`;
  }
  if (timeUnit === "seconds_per_unit") {
    return `${minutesPerUnitToSecondsPerUnit(minutes).toLocaleString("sv-SE", { maximumFractionDigits: 2 })} sek`;
  }
  return `${formatRunMinutes(minutes)} min`;
}
