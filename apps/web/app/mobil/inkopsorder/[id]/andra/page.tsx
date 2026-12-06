import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { apiGet } from "../../../../../lib/api";
import { COVERAGE_STATUSES } from "../../../../../lib/purchaseCoverage";
import type { PurchaseOrder, PurchaseOrderRow } from "../../../../../lib/types";
import { MobilePurchaseHeaderForm } from "../../../../../components/mobile/purchase/MobilePurchaseHeaderForm";

// Ändra the order's header. Only an open order's header can be changed —
// any other goes back to its card.
export default async function MobilePurchaseOrderEditPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const order = await apiGet<PurchaseOrder>(`/api/v1/purchase-orders/${id}`, cookieHeader).catch(() => null);
  if (!order) notFound();
  if (!COVERAGE_STATUSES.has(order.status)) redirect(`/mobil/inkopsorder/${id}`);
  const rows = await apiGet<PurchaseOrderRow[]>(`/api/v1/purchase-orders/${id}/rows`, cookieHeader);
  return <MobilePurchaseHeaderForm order={order} rows={rows} />;
}
