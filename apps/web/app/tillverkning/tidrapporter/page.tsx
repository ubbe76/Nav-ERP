import { headers } from "next/headers";
import { AppShell } from "../../../components/AppShell";
import { TimeReportsPageClient } from "../../../components/timereport/TimeReportsPageClient";
import { apiGet } from "../../../lib/api";
import type { PageSearchParams } from "../../../lib/listQuery";
import { listRequest } from "../../../lib/listPageSize";
import type { EmployeeDirectoryEntry, Paged, TimeReport } from "../../../lib/types";

export default async function TimeReportsPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const { source, pageSize } = await listRequest("/tillverkning/tidrapporter", "/api/v1/time-reports", searchParams);
  const [reports, employees, timeSettings] = await Promise.all([
    apiGet<Paged<TimeReport>>(source, cookieHeader),
    apiGet<EmployeeDirectoryEntry[]>("/api/v1/employees/directory", cookieHeader),
    apiGet<{ timeKindSplit?: boolean }>("/api/v1/settings/terminal", cookieHeader).catch(() => ({ timeKindSplit: false })),
  ]);

  return (
    <AppShell>
      <TimeReportsPageClient reports={reports} source={source} employees={employees} pageSize={pageSize} timeKindSplit={timeSettings.timeKindSplit === true} />
    </AppShell>
  );
}
