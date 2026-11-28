import { headers } from "next/headers";
import { AppShell } from "../../../components/AppShell";
import { SplitListPage } from "../../../components/split/SplitListPage";
import { TableView } from "../../../components/split/ListViewToggle";
import { listPageView } from "../../../lib/listViewServer";
import { InquiriesPageClient } from "../../../components/purchase/InquiriesPageClient";
import { apiGet } from "../../../lib/api";
import type { PageSearchParams } from "../../../lib/listQuery";
import { listRequest } from "../../../lib/listPageSize";
import type { Inquiry, Paged } from "../../../lib/types";

export default async function InquiriesPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  // Lista och kort: without a filter or a shortcut in the address, the narrow
  // list beside an empty card (unless the user chose Visa som tabell).
  if ((await listPageView("/inkop/forfragningar", searchParams)) === "list") return <SplitListPage list="/inkop/forfragningar" />;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const { source, pageSize } = await listRequest("/inkop/forfragningar", "/api/v1/inquiries", searchParams, ["status"]);
  const inquiries = await apiGet<Paged<Inquiry>>(source, cookieHeader);

  return (
    <AppShell>
      <TableView list="/inkop/forfragningar">
        <InquiriesPageClient inquiries={inquiries} source={source} pageSize={pageSize} />
      </TableView>
    </AppShell>
  );
}
