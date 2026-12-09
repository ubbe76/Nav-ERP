import { headers } from "next/headers";
import { apiGet } from "../../../lib/api";
import { suggestsRest, type RestSuggestionSettings } from "../../../lib/restSuggestion";
import type { EmployeeDirectoryEntry, TerminalStation } from "../../../lib/types";
import { MobileStamp } from "../../../components/mobile/stamp/MobileStamp";

export const dynamic = "force-dynamic";

// Stämpla in the mobile part (lib/mobileStamp.ts) — the stamp terminal's
// work on a phone: stamp in on operations and out of them, only for an
// employee who is already present (närvaro is stamped at the terminal, the
// user's decision 2026-12-06). The same reads as the terminal; the open
// stamps and attendance are read by the client once the employee is known.
// ?starta=1 (the operation list, with &to=<manufacturingOrderId> only that
// order's operations — the TO card's Stämpla) and ?ut=<stampSessionId>
// (Stämpla ut) come from the address.
export default async function MobileStampPage(props: { searchParams: Promise<{ starta?: string; to?: string; ut?: string }> }) {
  const searchParams = await props.searchParams;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const [employees, stations, settings] = await Promise.all([
    apiGet<EmployeeDirectoryEntry[]>("/api/v1/employees/directory", cookieHeader),
    apiGet<TerminalStation[]>("/api/v1/terminal/stations", cookieHeader),
    apiGet<
      RestSuggestionSettings & {
        allowMultipleStamps?: boolean;
        timeKindSplit?: boolean;
        terminalPinRequired?: boolean;
      }
    >("/api/v1/settings/terminal", cookieHeader),
  ]);

  const view = searchParams.ut ? { kind: "out" as const, sessionId: searchParams.ut } : searchParams.starta ? { kind: "start" as const, to: searchParams.to ?? null } : { kind: "home" as const };

  return (
    <MobileStamp
      employees={employees.filter((e) => e.active)}
      stations={stations}
      allowMultipleStamps={settings.allowMultipleStamps === true}
      timeKindSplit={settings.timeKindSplit === true}
      restSuggestStamp={suggestsRest(settings, "stamp")}
      pinRequired={settings.terminalPinRequired === true}
      view={view}
    />
  );
}
