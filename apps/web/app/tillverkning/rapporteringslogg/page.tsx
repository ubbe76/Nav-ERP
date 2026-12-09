import { headers } from "next/headers";
import { AppShell } from "../../../components/AppShell";
import { MoReportLogPageClient } from "../../../components/manufacturing/MoReportLogPageClient";
import { apiGet } from "../../../lib/api";
import type { PageSearchParams } from "../../../lib/listQuery";
import { listRequest } from "../../../lib/listPageSize";
import type { MoReportLogRow } from "../../../lib/moReportLog";
import type { EmployeeDirectoryEntry, Paged, WorkCenter } from "../../../lib/types";

// Tillverkning → Rapporteringslogg (the user 2026-12-09): the TO card's
// Rapporteringar across every order, filtered on date, type, resource and
// employee.
const REPORT_LOG_FILTERS = ["type", "workCenterId", "employeeId", "from", "to", "hideUndone"];

export default async function ReportLogPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const { source, pageSize } = await listRequest("/tillverkning/rapporteringslogg", "/api/v1/manufacturing-reports", searchParams, REPORT_LOG_FILTERS);
  const [log, workCenters, employees] = await Promise.all([
    apiGet<Paged<MoReportLogRow>>(source, cookieHeader),
    // The resource register is an office read — the verkstadsprofil gets the
    // list without the Resurs filter.
    apiGet<WorkCenter[]>("/api/v1/work-centers", cookieHeader).catch(() => [] as WorkCenter[]),
    apiGet<EmployeeDirectoryEntry[]>("/api/v1/employees/directory", cookieHeader).catch(() => [] as EmployeeDirectoryEntry[]),
  ]);

  return (
    <AppShell>
      <MoReportLogPageClient log={log} source={source} pageSize={pageSize} workCenters={workCenters} employees={employees} />
    </AppShell>
  );
}
