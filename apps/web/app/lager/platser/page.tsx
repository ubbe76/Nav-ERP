import { headers } from "next/headers";
import { AppShell } from "../../../components/AppShell";
import { WarehousesSection } from "../../../components/stock/WarehousesSection";
import { LocationsSection } from "../../../components/stock/LocationsSection";
import { apiGet } from "../../../lib/api";
import type { PageSearchParams } from "../../../lib/listQuery";
import { listRequest } from "../../../lib/listPageSize";
import type { Paged, StockLocationRegisterRow, Warehouse } from "../../../lib/types";
import shellStyles from "../../../components/AppShell.module.css";
import { HelpLink } from "../../../components/ui/HelpLink";
import { loadMultipleWarehouses } from "../../../lib/warehouseMode";

export default async function StockPlacesPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const { source, pageSize } = await listRequest("/lager/platser", "/api/v1/stock/locations/register", searchParams, ["warehouseId", "status", "blocked"]);
  const [warehouses, locationsPage, multipleWarehouses] = await Promise.all([
    apiGet<Warehouse[]>("/api/v1/stock/warehouses", cookieHeader),
    // The register is the one place that shows deactivated locations (status
    // filter) — a location emptied by a move or a delivery is deactivated.
    apiGet<Paged<StockLocationRegisterRow>>(source, cookieHeader),
    loadMultipleWarehouses(cookieHeader),
  ]);

  return (
    <AppShell>
      <div className={shellStyles.topbar}>
        <div>
          <div className={shellStyles.title}>Lagerplatser</div>
        </div>
        <HelpLink chapter="lager" anchor="lagerplatser" label="Hjälp om lagerplatser" />
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 32 }}>
        {/* Flera lager off (System → Inställningar): the one warehouse is never shown. */}
        {multipleWarehouses && <WarehousesSection warehouses={warehouses} />}
        <LocationsSection locations={locationsPage} source={source} pageSize={pageSize} warehouses={warehouses} />
      </div>
    </AppShell>
  );
}
