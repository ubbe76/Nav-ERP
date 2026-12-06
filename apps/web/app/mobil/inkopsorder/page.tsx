import { stockholmToday } from "../../../lib/date";
import type { PageSearchParams } from "../../../lib/listQuery";
import { MobilePurchaseOrders, type MobilePurchaseFilter } from "../../../components/mobile/purchase/MobilePurchaseOrders";

const first = (value: string | string[] | undefined): string => (Array.isArray(value) ? (value[0] ?? "") : (value ?? ""));

// Inköpsorder in the mobile part. ?status=late (the start screen's Sena
// inköpsorder) opens Sena, ?status=all Alla; anything else Öppna.
export default async function MobilePurchaseOrdersPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  const status = first(searchParams.status);
  const filter: MobilePurchaseFilter = status === "late" ? "late" : status === "all" ? "all" : "open";
  return <MobilePurchaseOrders initialFilter={filter} initialSearch={first(searchParams.search)} today={stockholmToday()} />;
}
