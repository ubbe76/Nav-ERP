import { headers } from "next/headers";
import { AppShell } from "../../../components/AppShell";
import { KontoplanPageClient } from "../../../components/economy/KontoplanPageClient";
import { apiGet, getCurrentUser } from "../../../lib/api";
import type { PageSearchParams } from "../../../lib/listQuery";
import { listRequest } from "../../../lib/listPageSize";
import type { Account, Paged } from "../../../lib/types";
import { canOpen } from "../../../lib/pageAccess";

// Every /accounts route is admin-gated in the API too (economy.routes.ts) —
// this page-level check just keeps a non-admin from seeing an empty/erroring
// list, same idiom as /system/anvandare.
export default async function KontoplanPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const user = await getCurrentUser(cookieHeader);

  if (!user || !canOpen(user, "/ekonomi/kontoplan")) {
    return (
      <AppShell>
        <p>Du saknar behörighet till den här sidan.</p>
      </AppShell>
    );
  }

  const { source, pageSize } = await listRequest("/ekonomi/kontoplan", "/api/v1/accounts", searchParams, ["includeInactive"]);
  const accounts = await apiGet<Paged<Account>>(source, cookieHeader);

  return (
    <AppShell>
      <KontoplanPageClient accounts={accounts} source={source} pageSize={pageSize} />
    </AppShell>
  );
}
