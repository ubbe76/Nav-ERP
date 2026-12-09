import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { AppShell } from "../../../../components/AppShell";
import { WorkCenterOperationsPageClient } from "../../../../components/manufacturing/WorkCenterOperationsPageClient";
import { apiGet } from "../../../../lib/api";
import type { PageSearchParams } from "../../../../lib/listQuery";
import { listRequest } from "../../../../lib/listPageSize";
import type { Paged, WorkCenter, WorkCenterOperation } from "../../../../lib/types";

// Tillverkning → Resurser → Operationer i beredningen (the user 2026-12-09):
// every routing operation the resource is the ordinarie or an alternativ
// resurs of, and Byt resurs for the checked ones. Legoresurser open the
// same page.
export default async function WorkCenterOperationsPage(props: { params: Promise<{ id: string }>; searchParams: Promise<PageSearchParams> }) {
  const { id } = await props.params;
  const searchParams = await props.searchParams;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const workCenter = await apiGet<WorkCenter>(`/api/v1/work-centers/${id}`, cookieHeader).catch(() => null);
  if (!workCenter) notFound();
  const { source, pageSize } = await listRequest(`/tillverkning/resurser/${id}`, `/api/v1/work-centers/${id}/routing-operations`, searchParams, [
    "role",
    "activeOnly",
  ]);
  const [operations, workCenters] = await Promise.all([
    apiGet<Paged<WorkCenterOperation>>(source, cookieHeader),
    // Byt resurs: the dialog's Ny resurs (it keeps the active ones of the
    // same kind). Without it the dialog just has nothing to offer.
    apiGet<WorkCenter[]>("/api/v1/work-centers", cookieHeader).catch(() => [] as WorkCenter[]),
  ]);

  return (
    <AppShell>
      <WorkCenterOperationsPageClient workCenter={workCenter} workCenters={workCenters} operations={operations} source={source} pageSize={pageSize} />
    </AppShell>
  );
}
