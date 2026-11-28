import { headers } from "next/headers";
import { AppShell } from "../../../components/AppShell";
import { OpenInvoicesPageClient } from "../../../components/sales/OpenInvoicesPageClient";
import { apiGet } from "../../../lib/api";
import type { PageSearchParams } from "../../../lib/listQuery";
import { listRequest } from "../../../lib/listPageSize";
import type { Customer, OpenInvoiceRow, Paged } from "../../../lib/types";

export default async function OpenInvoicesPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const { source, pageSize } = await listRequest("/forsaljning/reskontra", "/api/v1/open-invoices", searchParams, [
    "customerId",
    "overdueOnly",
  ]);
  const [openInvoices, customers] = await Promise.all([
    apiGet<Paged<OpenInvoiceRow>>(source, cookieHeader),
    // Form dropdown data — fetched in full until a searchable picker exists.
    apiGet<Paged<Customer>>("/api/v1/customers?limit=1000", cookieHeader),
  ]);

  return (
    <AppShell>
      <OpenInvoicesPageClient openInvoices={openInvoices} source={source} customers={customers.rows} pageSize={pageSize} />
    </AppShell>
  );
}
