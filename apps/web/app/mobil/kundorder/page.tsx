import { MobileSalesOrderList } from "../../../components/mobile/salesorder/MobileSalesOrderList";

// Kundorder in the mobile part (lib/mobile.ts): the list is read by the client
// (search, Öppna / Alla, Visa fler); ?visa=alla and ?search= give the start.
export default async function MobileSalesOrdersPage(props: { searchParams: Promise<{ visa?: string; search?: string }> }) {
  const searchParams = await props.searchParams;
  return <MobileSalesOrderList initialView={searchParams.visa === "alla" ? "all" : "open"} initialSearch={searchParams.search ?? ""} />;
}
