import { headers } from "next/headers";
import { apiGet } from "../../../lib/api";
import { stockholmToday } from "../../../lib/date";
import { MOBILE_DELIVERY_LIMIT, mobileDeliveryTo, mobileDeliveryView } from "../../../lib/mobileDelivery";
import type { Paged, PurchaseOrder } from "../../../lib/types";
import { MobileReceiptList } from "../../../components/mobile/receipt/MobileReceiptList";

// Mobildelens Inleverans — Väntas in: the receivable inköpsordrar (Skickad,
// Bekräftad, Delvis mottagen — the desktop routine's Mottagbara ordrar),
// earliest Nästa leveransdatum first, so the late ones come first. ?visa=
// is the segment: idag (the default — today's and late), veckan (to the
// week's Sunday) or alla (undated orders too) — the same views as Utleverans'
// list (lib/mobileDelivery.ts).
export default async function MobileReceiptListPage(props: { searchParams: Promise<{ visa?: string }> }) {
  const searchParams = await props.searchParams;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const today = stockholmToday();
  const filter = mobileDeliveryView(searchParams.visa);
  const deliveryTo = mobileDeliveryTo(filter, today);

  let orders: Paged<PurchaseOrder> | null = null;
  try {
    orders = await apiGet<Paged<PurchaseOrder>>(
      `/api/v1/purchase-orders?status=sent,confirmed,partially_received&withOpenRows=true&sort=delivery&limit=${MOBILE_DELIVERY_LIMIT}` +
        (deliveryTo ? `&deliveryTo=${deliveryTo}` : ""),
      cookieHeader,
    );
  } catch {
    orders = null;
  }

  return <MobileReceiptList orders={orders?.rows ?? null} total={orders?.total ?? 0} filter={filter} today={today} />;
}
