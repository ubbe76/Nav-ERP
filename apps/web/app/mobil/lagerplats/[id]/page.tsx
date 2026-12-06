import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { apiGet } from "../../../../lib/api";
import type { Paged, StockBalance, StockLocation } from "../../../../lib/types";
import { MobileLocationCard } from "../../../../components/mobile/location/MobileLocationCard";

export const dynamic = "force-dynamic";

// A lagerplats in the mobile part. The API has no GET for one place, so the
// place is found in the list (inactive ones too — an old label still opens
// its place).
export default async function MobileLocationPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const [locations, balancesPage] = await Promise.all([
    apiGet<StockLocation[]>("/api/v1/stock/locations?includeInactive=true", cookieHeader).catch(() => null),
    apiGet<Paged<StockBalance>>(`/api/v1/stock/balances?locationId=${id}&limit=1000`, cookieHeader).catch(() => null),
  ]);
  const location = locations?.find((l) => l.id === id);
  if (!location) notFound();

  return <MobileLocationCard location={location} balances={balancesPage?.rows ?? null} />;
}
