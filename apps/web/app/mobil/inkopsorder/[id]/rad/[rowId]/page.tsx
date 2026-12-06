import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { apiGet } from "../../../../../../lib/api";
import { COVERAGE_STATUSES } from "../../../../../../lib/purchaseCoverage";
import type { PurchaseOrder, PurchaseOrderRow } from "../../../../../../lib/types";
import { MobilePurchaseRowEdit } from "../../../../../../components/mobile/purchase/MobilePurchaseRowEdit";

// Ändra one row. A row that is gone (removed meanwhile) or an order that is
// no longer open goes back to the card.
export default async function MobilePurchaseRowEditPage(props: { params: Promise<{ id: string; rowId: string }> }) {
  const { id, rowId } = await props.params;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const order = await apiGet<PurchaseOrder>(`/api/v1/purchase-orders/${id}`, cookieHeader).catch(() => null);
  if (!order) notFound();
  const rows = await apiGet<PurchaseOrderRow[]>(`/api/v1/purchase-orders/${id}/rows`, cookieHeader);
  const row = rows.find((r) => r.id === rowId);
  if (!row || !COVERAGE_STATUSES.has(order.status)) redirect(`/mobil/inkopsorder/${id}`);
  return <MobilePurchaseRowEdit order={order} row={row} />;
}
