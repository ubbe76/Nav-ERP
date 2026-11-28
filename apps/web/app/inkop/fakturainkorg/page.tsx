import { headers } from "next/headers";
import { AppShell } from "../../../components/AppShell";
import { InvoiceInboxPageClient } from "../../../components/purchase/InvoiceInboxPageClient";
import { apiGet } from "../../../lib/api";
import type { PageSearchParams } from "../../../lib/listQuery";
import { listRequest } from "../../../lib/listPageSize";
import type { InvoiceScanListRow } from "../../../lib/invoiceScan";
import type { Paged } from "../../../lib/types";

export default async function InvoiceInboxPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const { source, pageSize } = await listRequest("/inkop/fakturainkorg", "/api/v1/invoice-scans", searchParams, ["status", "source"]);
  const scans = await apiGet<Paged<InvoiceScanListRow>>(source, cookieHeader);

  return (
    <AppShell>
      <InvoiceInboxPageClient scans={scans} source={source} pageSize={pageSize} />
    </AppShell>
  );
}
