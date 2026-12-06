import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { apiGet } from "../../../../lib/api";
import { salesDocumentKind } from "../../../../lib/salesDocumentKind";
import type { Customer, PartnerContact, SalesOrder, SalesOrderRow } from "../../../../lib/types";
import { MobileNotice, MobileScreen } from "../../../../components/mobile/MobileScreen";
import { MobileSalesOrderCard } from "../../../../components/mobile/salesorder/MobileSalesOrderCard";
import styles from "../../../../components/mobile/Mobile.module.css";

export const dynamic = "force-dynamic";

// One kundorder in the mobile part. An offert (OF-) is not shown here — the
// mobile part has no quote screen — so a quote's id says so instead. The
// customer and its contacts are read for Ring/E-post and the address; a
// failed read leaves them out.
export default async function MobileSalesOrderPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const order = await apiGet<SalesOrder>(`/api/v1/sales-orders/${id}`, cookieHeader).catch(() => null);
  if (!order) notFound();

  if ((order.documentKind ?? salesDocumentKind(order)) === "quote") {
    return (
      <MobileScreen title={order.quoteNumber ?? order.orderNumber} subtitle={order.customerName} back="/mobil/kundorder">
        <MobileNotice tone="warn">
          {order.quoteNumber ?? order.orderNumber} är en offert. Offerter visas inte i mobildelen — öppna den i hela Nav på en dator.
        </MobileNotice>
        <Link href="/mobil/kundorder" className={styles.secondary}>
          Till kundordrarna
        </Link>
      </MobileScreen>
    );
  }

  const [rows, customer, contacts] = await Promise.all([
    apiGet<SalesOrderRow[]>(`/api/v1/sales-orders/${id}/rows`, cookieHeader),
    apiGet<Customer>(`/api/v1/customers/${order.customerId}`, cookieHeader).catch(() => null),
    apiGet<PartnerContact[]>(`/api/v1/customers/${order.customerId}/contacts`, cookieHeader).catch(() => [] as PartnerContact[]),
  ]);

  return <MobileSalesOrderCard order={order} rows={rows} customer={customer} contacts={contacts} />;
}
