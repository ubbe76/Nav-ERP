import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { apiGet } from "../../../../lib/api";
import type {
  LegoPurchaseOperation,
  ManufacturingOrder,
  ManufacturingOrderCoverage,
  MOMaterialConsumption,
  MOOperation,
  OrderRevisions,
} from "../../../../lib/types";
import { MobileManufacturingOrderCard } from "../../../../components/mobile/manufacturing/MobileManufacturingOrderCard";

export const dynamic = "force-dynamic";

// One tillverkningsorder in the mobile part (lib/mobileManufacturingOrder.ts).
// The desktop card's reads, without prices: the order, its operations and
// material; what covers the material, the drawings and the lego purchases
// never fail the screen (a failed read leaves that part out).
export default async function MobileManufacturingOrderPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const order = await apiGet<ManufacturingOrder>(`/api/v1/manufacturing-orders/${id}`, cookieHeader).catch(() => null);
  if (!order) notFound();

  const [operations, materials, coverage, revisions, legoPurchases] = await Promise.all([
    apiGet<MOOperation[]>(`/api/v1/manufacturing-orders/${id}/operations`, cookieHeader),
    apiGet<MOMaterialConsumption[]>(`/api/v1/manufacturing-orders/${id}/materials`, cookieHeader),
    apiGet<ManufacturingOrderCoverage>(`/api/v1/manufacturing-orders/${id}/coverage`, cookieHeader).catch(() => null),
    apiGet<OrderRevisions>(`/api/v1/manufacturing-orders/${id}/revisions`, cookieHeader).catch(() => null),
    apiGet<LegoPurchaseOperation[]>(`/api/v1/manufacturing-orders/${id}/lego-purchases`, cookieHeader).catch(() => [] as LegoPurchaseOperation[]),
  ]);

  return (
    <MobileManufacturingOrderCard
      order={order}
      operations={operations}
      materials={materials}
      coverage={coverage}
      revisions={revisions}
      legoPurchases={legoPurchases}
    />
  );
}
