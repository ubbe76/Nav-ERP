import { headers } from "next/headers";
import { apiGet, getCurrentUser } from "../../../lib/api";
import { suggestsRest, type RestSuggestionSettings } from "../../../lib/restSuggestion";
import type { EmployeeDirectoryEntry, TerminalStation } from "../../../lib/types";
import { MobileReport } from "../../../components/mobile/report/MobileReport";

export const dynamic = "force-dynamic";

// Rapportera in the mobile part (lib/mobile.ts) — Tillverkning → Rapportera
// on a phone: time and quantities afterwards, never närvaro (the user's
// decision 2026-12-06). The same reads as the desktop page; the list itself
// is read by the client. ?to=<manufacturingOrderId> (a scanned TO) and
// ?op=<operationId> (the report form) come from the address.
export default async function MobileReportPage(props: { searchParams: Promise<{ to?: string; op?: string }> }) {
  const searchParams = await props.searchParams;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const [employees, stations, settings, user] = await Promise.all([
    apiGet<EmployeeDirectoryEntry[]>("/api/v1/employees/directory", cookieHeader),
    apiGet<TerminalStation[]>("/api/v1/terminal/stations", cookieHeader),
    // Rest som förslag i antalsfältet → Rapportering, and Dela tid i ställ och
    // produktion; a failed read keeps the defaults.
    apiGet<RestSuggestionSettings & { timeKindSplit?: boolean }>("/api/v1/settings/terminal", cookieHeader).catch(() => null),
    getCurrentUser(cookieHeader),
  ]);

  return (
    <MobileReport
      employees={employees.filter((e) => e.active)}
      stations={stations}
      suggestRest={suggestsRest(settings, "report")}
      timeKindSplit={settings?.timeKindSplit === true}
      // Ångra rapportering removes the time report too — the TO card's rule.
      canUndo={user?.role === "admin" || user?.role === "supervisor"}
      toId={searchParams.to ?? null}
      operationId={searchParams.op ?? null}
    />
  );
}
