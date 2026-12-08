import { headers } from "next/headers";
import { AppShell } from "../../../components/AppShell";
import { SplitListPage } from "../../../components/split/SplitListPage";
import { TableView } from "../../../components/split/ListViewToggle";
import { listPageView } from "../../../lib/listViewServer";
import { SupplierInvoicesPageClient } from "../../../components/purchase/SupplierInvoicesPageClient";
import { apiGet } from "../../../lib/api";
import type { PageSearchParams } from "../../../lib/listQuery";
import { listRequest } from "../../../lib/listPageSize";
import type { BankSettingsView, Paged, SupplierInvoice } from "../../../lib/types";

export default async function SupplierInvoicesPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  // Lista och kort: without a filter or a shortcut in the address, the narrow
  // list beside an empty card (unless the user chose Visa som tabell).
  if ((await listPageView("/inkop/leverantorsfakturor", searchParams)) === "list") return <SplitListPage list="/inkop/leverantorsfakturor" />;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  // stage: the tabs (Att godkänna, Att betala …) and the narrow list's chips.
  const { source, pageSize } = await listRequest("/inkop/leverantorsfakturor", "/api/v1/supplier-invoices", searchParams, ["stage"]);
  const [invoices, bank] = await Promise.all([
    apiGet<Paged<SupplierInvoice>>(source, cookieHeader),
    // Att betala's Skapa betalfil needs System → Bank filled in.
    apiGet<BankSettingsView>("/api/v1/bank-settings", cookieHeader).catch(() => null),
  ]);

  return (
    <AppShell>
      <TableView list="/inkop/leverantorsfakturor">
        <SupplierInvoicesPageClient invoices={invoices} source={source} pageSize={pageSize} bankMissing={(bank?.missing ?? []).length > 0} />
      </TableView>
    </AppShell>
  );
}
