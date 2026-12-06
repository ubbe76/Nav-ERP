import type { ReactNode } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser } from "../../lib/api";
import { loadMultipleWarehouses } from "../../lib/warehouseMode";
import { PermissionsProvider } from "../../components/PermissionsProvider";
import { ReadOnlyBanner } from "../../components/ReadOnlyBanner";
import { ConfirmDialogHost } from "../../components/ui/ConfirmDialogHost";
import { NoticeHost } from "../../components/ui/NoticeHost";
import { WarehouseModeProvider } from "../../components/stock/WarehouseMode";

export const metadata: Metadata = { title: "nav mobil" };

// Mobildelen (lib/mobile.ts): Nav on a phone, without AppShell — every
// screen draws its own header (MobileScreen). The providers AppShell would
// give are mounted here: permissions (tiles and links by the account's
// access), Flera lager's place labels, the app's confirmation dialog (never
// window.confirm — Safari on iPhone can stop showing it) and the notices.
export default async function MobileLayout({ children }: { children: ReactNode }) {
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const [user, multipleWarehouses] = await Promise.all([getCurrentUser(cookieHeader), loadMultipleWarehouses(cookieHeader)]);
  if (!user) redirect("/login");

  return (
    <PermissionsProvider role={user.role} permissions={user.permissions}>
      <WarehouseModeProvider multipleWarehouses={multipleWarehouses}>
        <ReadOnlyBanner readOnly={user.readOnly} flush />
        {children}
        <ConfirmDialogHost />
        <NoticeHost />
      </WarehouseModeProvider>
    </PermissionsProvider>
  );
}
