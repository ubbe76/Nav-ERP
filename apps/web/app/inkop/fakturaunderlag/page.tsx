import { headers } from "next/headers";
import { AppShell } from "../../../components/AppShell";
import { PurchaseInvoiceBasisPageClient } from "../../../components/purchase/PurchaseInvoiceBasisPageClient";
import { apiGet } from "../../../lib/api";
import type { PageSearchParams } from "../../../lib/listQuery";
import { listRequest } from "../../../lib/listPageSize";
import type { Paged, PurchaseInvoiceBasisEntry, Supplier } from "../../../lib/types";

export default async function PurchaseInvoiceBasisPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const { source, pageSize } = await listRequest("/inkop/fakturaunderlag", "/api/v1/purchase-invoice-basis", searchParams, ["invoiced", "supplierId"]);
  const [basis, suppliers] = await Promise.all([
    apiGet<Paged<PurchaseInvoiceBasisEntry>>(source, cookieHeader),
    // Filter dropdown data — fetched in full until a searchable picker exists.
    apiGet<Paged<Supplier>>("/api/v1/suppliers?limit=1000", cookieHeader),
  ]);

  return (
    <AppShell>
      <PurchaseInvoiceBasisPageClient basis={basis} source={source} suppliers={suppliers.rows} pageSize={pageSize} />
    </AppShell>
  );
}
