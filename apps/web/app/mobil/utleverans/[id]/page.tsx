import { headers } from "next/headers";
import { apiGet } from "../../../../lib/api";
import { suggestsRest } from "../../../../lib/restSuggestion";
import type {
  SalesOrder,
  SalesOrderRow,
  StockLocation,
  SystemSettings,
} from "../../../../lib/types";
import { MobileDelivery } from "../../../../components/mobile/delivery/MobileDelivery";
import { MobileScreen } from "../../../../components/mobile/MobileScreen";
import mobile from "../../../../components/mobile/Mobile.module.css";

// Mobildelen → Utleverans, one order: the same reads as Försäljning →
// Utleverans (app/forsaljning/utleverans/page.tsx). Any order may be named
// in the address (the Leverera button of /mobil/kundorder/[id] links here) —
// the routine says why when it cannot be delivered.
export default async function MobileDeliveryPage(props: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await props.params;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;

  const order = await apiGet<SalesOrder>(
    `/api/v1/sales-orders/${id}`,
    cookieHeader,
  ).catch(() => null);
  if (!order) {
    return (
      <MobileScreen title="Utleverans" back="/mobil/utleverans">
        <p className={mobile.empty}>Kundordern finns inte.</p>
      </MobileScreen>
    );
  }
  const [rows, locations, settings] = await Promise.all([
    apiGet<SalesOrderRow[]>(
      `/api/v1/sales-orders/${order.id}/rows`,
      cookieHeader,
    ),
    apiGet<StockLocation[]>("/api/v1/stock/locations", cookieHeader),
    // Rest som förslag i antalsfältet (a failed read keeps the default).
    apiGet<SystemSettings>("/api/v1/settings", cookieHeader).catch(() => null),
  ]);

  return (
    <MobileDelivery
      order={order}
      rows={rows}
      locations={locations}
      suggestRest={suggestsRest(settings, "delivery")}
    />
  );
}
