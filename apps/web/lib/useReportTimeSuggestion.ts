"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "./api";
import { durationFromHours } from "./duration";
import { suggestedReportHours } from "./moSuggestions";
import type { MOOperation, TerminalOperation, TimeKind, TimeReport } from "./types";

// Rapportera's Tid suggestion (Tillverkning → Rapportera and the mobile
// part): what remains of the operation's planned time — setup + run time per
// unit × order quantity, less the time already reported on it (per Typ when
// the time is split) — the TO card's Rapportera tid rule
// (suggestedReportHours). The operation's times and time reports are read
// once per operation; until they land, and when the read fails, there is no
// suggestion. `text` is tt:mm ("" = none) and `loaded` turns true when the
// read landed — the form then selects the field so typing replaces it. The
// caller keeps what was typed ("manuellt vinner").
export function useReportTimeSuggestion(
  row: Pick<TerminalOperation, "manufacturingOrderId" | "operationId" | "orderQuantity">,
  kind: TimeKind | "",
  timeKindSplit: boolean,
): { text: string; loaded: boolean } {
  const [planned, setPlanned] = useState<{ operation: MOOperation | undefined; timeReports: TimeReport[] } | null>(null);
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiFetch<MOOperation[]>(`/api/v1/manufacturing-orders/${row.manufacturingOrderId}/operations`),
      apiFetch<TimeReport[]>(`/api/v1/manufacturing-orders/${row.manufacturingOrderId}/time-reports`),
    ])
      .then(([operations, timeReports]) => {
        if (!cancelled) setPlanned({ operation: operations.find((op) => op.id === row.operationId), timeReports });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [row.manufacturingOrderId, row.operationId]);
  const hours = planned ? suggestedReportHours(planned.operation, row.orderQuantity, planned.timeReports, timeKindSplit ? kind : "") : "";
  return { text: hours === "" ? "" : durationFromHours(hours), loaded: planned !== null };
}
