import { headers } from "next/headers";
import { AppShell } from "../../../components/AppShell";
import { BankFilesPageClient } from "../../../components/banking/BankFilesPageClient";
import { apiGet } from "../../../lib/api";
import { listRequest } from "../../../lib/listPageSize";
import type { PageSearchParams } from "../../../lib/listQuery";
import type { BankFileListRow, Paged } from "../../../lib/types";

export default async function SalesBankFilesPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const { source, pageSize } = await listRequest("/forsaljning/bankfiler", "/api/v1/bank-files", searchParams, [], { direction: "credit" });
  const files = await apiGet<Paged<BankFileListRow>>(source, cookieHeader);
  return (
    <AppShell>
      <BankFilesPageClient direction="credit" files={files} source={source} pageSize={pageSize} />
    </AppShell>
  );
}
