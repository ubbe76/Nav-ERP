import { headers } from "next/headers";
import { AppShell } from "../../../components/AppShell";
import { PaymentBatchesPageClient } from "../../../components/banking/PaymentBatchesPageClient";
import { apiGet } from "../../../lib/api";
import { listRequest } from "../../../lib/listPageSize";
import type { PageSearchParams } from "../../../lib/listQuery";
import type { Paged, PaymentBatchListRow } from "../../../lib/types";

export default async function PaymentBatchesPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const { source, pageSize } = await listRequest("/inkop/betalfiler", "/api/v1/payment-batches", searchParams, ["status"]);
  const batches = await apiGet<Paged<PaymentBatchListRow>>(source, cookieHeader);
  return (
    <AppShell>
      <PaymentBatchesPageClient batches={batches} source={source} pageSize={pageSize} />
    </AppShell>
  );
}
