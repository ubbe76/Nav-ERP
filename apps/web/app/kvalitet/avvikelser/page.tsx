import { headers } from "next/headers";
import { AppShell } from "../../../components/AppShell";
import { DeviationsPageClient } from "../../../components/quality/DeviationsPageClient";
import { apiGet } from "../../../lib/api";
import type { PageSearchParams } from "../../../lib/listQuery";
import { listRequest } from "../../../lib/listPageSize";
import { getResponsibleCandidates, type DeviationListRow, type DeviationReason } from "../../../lib/quality";
import type { Paged } from "../../../lib/types";

// The filters the URL carries to GET /deviations (the list toolbar owns
// type/status/reasonId/responsibleUserId/overdue; the rest arrive from links
// such as a customer card's "Visa alla").
const FILTER_KEYS = [
  "type",
  "status",
  "reasonId",
  "responsibleUserId",
  "overdue",
  "customerId",
  "supplierId",
  "articleId",
  "salesOrderId",
  "invoiceId",
  "purchaseOrderId",
  "manufacturingOrderId",
  "from",
  "to",
];

export default async function DeviationsPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const { source, pageSize } = await listRequest("/kvalitet/avvikelser", "/api/v1/deviations", searchParams, FILTER_KEYS);
  const [deviations, reasons, responsible] = await Promise.all([
    apiGet<Paged<DeviationListRow>>(source, cookieHeader),
    apiGet<DeviationReason[]>("/api/v1/deviation-reasons", cookieHeader),
    getResponsibleCandidates(cookieHeader),
  ]);

  return (
    <AppShell>
      <DeviationsPageClient deviations={deviations} source={source} pageSize={pageSize} reasons={reasons} responsible={responsible} />
    </AppShell>
  );
}
