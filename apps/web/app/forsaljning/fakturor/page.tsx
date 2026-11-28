import { headers } from "next/headers";
import { AppShell } from "../../../components/AppShell";
import { SplitListPage } from "../../../components/split/SplitListPage";
import { TableView } from "../../../components/split/ListViewToggle";
import { listPageView } from "../../../lib/listViewServer";
import { InvoicesPageClient } from "../../../components/sales/InvoicesPageClient";
import { apiGet } from "../../../lib/api";
import type { PageSearchParams } from "../../../lib/listQuery";
import { listRequest } from "../../../lib/listPageSize";
import type { Invoice, Paged } from "../../../lib/types";

export default async function InvoicesPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  // Lista och kort: without a filter or a shortcut in the address, the narrow
  // list beside an empty card (unless the user chose Visa som tabell).
  if ((await listPageView("/forsaljning/fakturor", searchParams)) === "list") return <SplitListPage list="/forsaljning/fakturor" />;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const { source, pageSize } = await listRequest("/forsaljning/fakturor", "/api/v1/invoices", searchParams, ["status"]);
  const invoices = await apiGet<Paged<Invoice>>(source, cookieHeader);
  // Prefills the create dialog when linked from a sales order's "Fakturera"
  // action (Task 9) — not a list filter, so it's kept out of listApiQuery.
  const orderId = typeof searchParams.orderId === "string" ? searchParams.orderId : undefined;

  return (
    <AppShell>
      <TableView list="/forsaljning/fakturor">
        <InvoicesPageClient invoices={invoices} source={source} initialOrderId={orderId} pageSize={pageSize} />
      </TableView>
    </AppShell>
  );
}
