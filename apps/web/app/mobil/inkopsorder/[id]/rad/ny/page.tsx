import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { apiGet } from "../../../../../../lib/api";
import { COVERAGE_STATUSES } from "../../../../../../lib/purchaseCoverage";
import type { PurchaseOrder, PurchaseOrderRow } from "../../../../../../lib/types";
import { MobilePurchaseRowNew } from "../../../../../../components/mobile/purchase/MobilePurchaseRowNew";

// + Ny rad. Rows are added to an open order only.
export default async function MobilePurchaseRowNewPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const order = await apiGet<PurchaseOrder>(`/api/v1/purchase-orders/${id}`, cookieHeader).catch(() => null);
  if (!order) notFound();
  if (!COVERAGE_STATUSES.has(order.status)) redirect(`/mobil/inkopsorder/${id}`);
  const rows = await apiGet<PurchaseOrderRow[]>(`/api/v1/purchase-orders/${id}/rows`, cookieHeader);
  return <MobilePurchaseRowNew order={order} rows={rows} />;
}
