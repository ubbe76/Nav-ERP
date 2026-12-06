import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { apiGet, getCurrentUser } from "../../lib/api";
import { canOpen } from "../../lib/pageAccess";
import { deviceOfUserAgent } from "../../lib/mobile";
import { isoWeekOf, stockholmToday } from "../../lib/date";
import { MobileStart, type MobileTodayCounts } from "../../components/mobile/MobileStart";

async function countOf(path: string, cookieHeader: string | undefined): Promise<number | null> {
  try {
    return (await apiGet<{ total: number }>(path, cookieHeader)).total;
  } catch {
    return null;
  }
}

function dateLabel(today: string): string {
  const text = new Intl.DateTimeFormat("sv-SE", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Europe/Stockholm",
  }).format(new Date(`${today}T12:00:00Z`));
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} · v${isoWeekOf(today).week}`;
}

// The start of the mobile part: scanning, the day's counts and the routines.
// The counts read the same lists as Översikten's Leveranser/Inleveranser
// (deliveryTo = today: today's and late ones, undated never) and the
// purchase list's Sen filter — each only when the account can open the
// routine it leads to.
export default async function MobileStartPage() {
  const requestHeaders = await headers();
  const cookieHeader = requestHeaders.get("cookie") ?? undefined;
  const user = await getCurrentUser(cookieHeader);
  if (!user) redirect("/login");
  const today = stockholmToday();

  const [receiptsDue, deliveriesDue, latePurchaseOrders] = await Promise.all([
    canOpen(user, "/mobil/inleverans")
      ? countOf(`/api/v1/purchase-orders?status=sent,confirmed,partially_received&deliveryTo=${today}&limit=1`, cookieHeader)
      : null,
    canOpen(user, "/mobil/utleverans")
      ? countOf(`/api/v1/sales-orders?status=confirmed,in_production&withOpenRows=true&deliveryTo=${today}&limit=1`, cookieHeader)
      : null,
    canOpen(user, "/mobil/inkopsorder") ? countOf("/api/v1/purchase-orders?status=late&limit=1", cookieHeader) : null,
  ]);
  const counts: MobileTodayCounts = { receiptsDue, deliveriesDue, latePurchaseOrders };

  return (
    <MobileStart
      user={{
        name: user.name,
        role: user.role,
        fullNavOnPhone: user.fullNavOnPhone === true,
        fullNavOnTablet: user.fullNavOnTablet === true,
      }}
      // The user agent's guess; the screen decides after load (an iPad reports a Mac).
      initialDevice={deviceOfUserAgent(requestHeaders.get("user-agent"))}
      today={counts}
      dateLabel={dateLabel(today)}
    />
  );
}
