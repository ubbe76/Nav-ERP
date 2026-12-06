import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser } from "../../lib/api";
import { canOpen } from "../../lib/pageAccess";
import { parseOverviewParams } from "../../lib/overview";
import { PermissionsProvider } from "../../components/PermissionsProvider";
import { OverviewWindowClient } from "../../components/overview/OverviewWindowClient";

// Översiktsfönstret (2026-12-06) — a window of its own beside Nav that
// shows the overview of what the user clicks in Behovsberäkning or Dagplan
// (lib/overviewWindow.ts). Rendered without AppShell, like Dagplanens
// Mötesläge: a read view, no dialogs, so no ConfirmDialogHost either. The
// permissions provider is mounted here because there is no AppShell.
export default async function OverviewWindowPage(props: { searchParams: Promise<{ typ?: string; id?: string; forslag?: string }> }) {
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const user = await getCurrentUser(cookieHeader);
  if (!user) redirect("/login");
  // proxy.ts already guards the page; this keeps a direct render honest too.
  if (!canOpen(user, "/oversikt")) redirect("/ingen-behorighet");
  const { typ, id, forslag } = await props.searchParams;

  return (
    <PermissionsProvider role={user.role} permissions={user.permissions}>
      <OverviewWindowClient initial={parseOverviewParams(typ, id)} initialPlanned={forslag === "1"} />
    </PermissionsProvider>
  );
}
