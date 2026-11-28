import { headers } from "next/headers";
import { AppShell } from "../../../components/AppShell";
import { ShipmentsPageClient } from "../../../components/shipping/ShipmentsPageClient";
import { apiGet } from "../../../lib/api";
import { listRequest } from "../../../lib/listPageSize";
import type { PageSearchParams } from "../../../lib/listQuery";
import type { Customer, Paged, ShipmentListRow } from "../../../lib/types";

export default async function ShipmentsPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const { source, pageSize } = await listRequest("/forsaljning/forsandelser", "/api/v1/shipments", searchParams, ["status", "customerId"]);
  const [shipments, customers] = await Promise.all([
    apiGet<Paged<ShipmentListRow>>(source, cookieHeader),
    apiGet<Paged<Customer>>("/api/v1/customers?limit=1000", cookieHeader),
  ]);
  return (
    <AppShell>
      <ShipmentsPageClient shipments={shipments} source={source} customers={customers.rows} pageSize={pageSize} />
    </AppShell>
  );
}
