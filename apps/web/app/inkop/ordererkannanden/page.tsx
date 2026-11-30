import { headers } from "next/headers";
import { AppShell } from "../../../components/AppShell";
import { OrderConfirmationInboxPageClient } from "../../../components/purchase/OrderConfirmationInboxPageClient";
import { apiGet } from "../../../lib/api";
import type { PageSearchParams } from "../../../lib/listQuery";
import { listRequest } from "../../../lib/listPageSize";
import type { OrderConfirmationListRow } from "../../../lib/orderConfirmation";
import type { Paged } from "../../../lib/types";

export default async function OrderConfirmationInboxPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const { source, pageSize } = await listRequest("/inkop/ordererkannanden", "/api/v1/order-confirmations", searchParams, ["status", "source"]);
  const confirmations = await apiGet<Paged<OrderConfirmationListRow>>(source, cookieHeader);

  return (
    <AppShell>
      <OrderConfirmationInboxPageClient confirmations={confirmations} source={source} pageSize={pageSize} />
    </AppShell>
  );
}
