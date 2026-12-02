import { headers } from "next/headers";
import { AppShell } from "../../../components/AppShell";
import { MaterialsPageClient } from "../../../components/articles/MaterialsPageClient";
import { apiGet } from "../../../lib/api";
import type { PageSearchParams } from "../../../lib/listQuery";
import { listRequest } from "../../../lib/listPageSize";
import type { Material, Paged } from "../../../lib/types";

export default async function MaterialsPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const { source, pageSize } = await listRequest("/artiklar/material", "/api/v1/materials", searchParams, ["source", "includeInactive"]);
  const materials = await apiGet<Paged<Material>>(source, cookieHeader);

  return (
    <AppShell>
      <MaterialsPageClient materials={materials} source={source} pageSize={pageSize} />
    </AppShell>
  );
}
