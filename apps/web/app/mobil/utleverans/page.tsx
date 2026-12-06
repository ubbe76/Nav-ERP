import { headers } from "next/headers";
import { apiGet } from "../../../lib/api";
import { stockholmToday } from "../../../lib/date";
import {
  mobileDeliveryListQuery,
  mobileDeliveryView,
} from "../../../lib/mobileDelivery";
import type { Paged, SalesOrder } from "../../../lib/types";
import { MobileDeliveryList } from "../../../components/mobile/delivery/MobileDeliveryList";

// Mobildelen → Utleverans, Att leverera: the deliverable customer orders
// (the same list as Försäljning → Utleverans' Levererbara ordrar), by
// ?visa=idag|veckan|alla (lib/mobileDelivery.ts). A failed read shows the
// reason instead of an empty list.
export default async function MobileDeliveryListPage(props: {
  searchParams: Promise<{ visa?: string | string[] }>;
}) {
  const searchParams = await props.searchParams;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const today = stockholmToday();
  const view = mobileDeliveryView(searchParams.visa);

  const orders = await apiGet<Paged<SalesOrder>>(
    `/api/v1/sales-orders?${mobileDeliveryListQuery(view, today)}`,
    cookieHeader,
  ).catch(() => null);

  return (
    <MobileDeliveryList
      view={view}
      today={today}
      orders={orders?.rows ?? null}
      total={orders?.total ?? 0}
    />
  );
}
