import { headers } from "next/headers";
import { apiGet } from "../../../../lib/api";
import { suggestsRest } from "../../../../lib/restSuggestion";
import type { PurchaseOrder, PurchaseOrderRow, StockLocation, SystemSettings } from "../../../../lib/types";
import { MobileNotice, MobileScreen } from "../../../../components/mobile/MobileScreen";
import { MobileReceipt } from "../../../../components/mobile/receipt/MobileReceipt";

// Mobildelens Inleverans for one inköpsorder — the same reads as the desktop
// routine (Inköp → Inleverans with ?order=). ?scan=<code> is the scan that
// opened the order from the list (an article): it is counted here.
export default async function MobileReceiptPage(props: { params: Promise<{ id: string }>; searchParams: Promise<{ scan?: string }> }) {
  const { id } = await props.params;
  const { scan } = await props.searchParams;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;

  const order = await apiGet<PurchaseOrder>(`/api/v1/purchase-orders/${id}`, cookieHeader).catch(() => null);
  if (!order) {
    return (
      <MobileScreen title="Inleverans" back="/mobil/inleverans">
        <MobileNotice tone="warn">Inköpsordern kunde inte öppnas.</MobileNotice>
      </MobileScreen>
    );
  }
  const [rows, locations, settings] = await Promise.all([
    apiGet<PurchaseOrderRow[]>(`/api/v1/purchase-orders/${order.id}/rows`, cookieHeader),
    apiGet<StockLocation[]>("/api/v1/stock/locations", cookieHeader),
    // Rest som förslag i antalsfältet (a failed read keeps the default).
    apiGet<SystemSettings>("/api/v1/settings", cookieHeader).catch(() => null),
  ]);

  return (
    <MobileReceipt
      // A new order is a new receipt: nothing counted follows along.
      key={order.id}
      order={order}
      rows={rows}
      locations={locations}
      suggestRest={suggestsRest(settings, "receipt")}
      initialScan={scan ?? null}
    />
  );
}
