import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { AppShell } from "../../../../components/AppShell";
import { OrderConfirmationReview } from "../../../../components/purchase/OrderConfirmationReview";
import { HelpLink } from "../../../../components/ui/HelpLink";
import shellStyles from "../../../../components/AppShell.module.css";
import { apiGet } from "../../../../lib/api";
import type { OrderConfirmationDetail } from "../../../../lib/orderConfirmation";

export default async function OrderConfirmationPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const confirmation = await apiGet<OrderConfirmationDetail>(`/api/v1/order-confirmations/${params.id}`, cookieHeader).catch(() => null);
  if (!confirmation) notFound();

  return (
    <AppShell>
      <div className={shellStyles.topbar}>
        <div>
          <div className={shellStyles.title}>{confirmation.confirmationNumber}</div>
          <div className={shellStyles.meta}>Ordererkännanden · {confirmation.filename}</div>
        </div>
        <HelpLink chapter="inkop" anchor="granska-ett-ordererkannande" label="Hjälp om att granska ett ordererkännande" />
      </div>
      <OrderConfirmationReview initial={confirmation} />
    </AppShell>
  );
}
