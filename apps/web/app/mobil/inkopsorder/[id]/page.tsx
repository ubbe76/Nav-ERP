import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { apiGet } from "../../../../lib/api";
import { stockholmToday } from "../../../../lib/date";
import { countDrawings } from "../../../../lib/mail";
import type { PartnerContact, PurchaseOrder, PurchaseOrderRow, Supplier } from "../../../../lib/types";
import { MobilePurchaseOrderCard, type MobileSupplierContact } from "../../../../components/mobile/purchase/MobilePurchaseOrderCard";

// The inköpsorder card of the mobile part: the same reads as the desktop
// card (order, rows, the drawings the send dialog offers), plus the
// supplier's huvudkontakt for Ring and E-post.
export default async function MobilePurchaseOrderPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;

  const order = await apiGet<PurchaseOrder>(`/api/v1/purchase-orders/${id}`, cookieHeader).catch(() => null);
  if (!order) notFound();

  const [rows, supplier, contacts] = await Promise.all([
    apiGet<PurchaseOrderRow[]>(`/api/v1/purchase-orders/${id}/rows`, cookieHeader),
    apiGet<Supplier>(`/api/v1/suppliers/${order.supplierId}`, cookieHeader).catch(() => null),
    apiGet<PartnerContact[]>(`/api/v1/suppliers/${order.supplierId}/contacts`, cookieHeader).catch(() => [] as PartnerContact[]),
  ]);
  const drawingCount = await countDrawings(
    rows.map((r) => r.articleId),
    cookieHeader
  );
  // Ring: the huvudkontakt's mobile or phone, else the supplier's number.
  // E-post: where a sent order goes (the API's rule), else the supplier's.
  const primary = contacts.find((c) => c.isPrimary) ?? null;
  const contact: MobileSupplierContact = {
    name: primary?.name ?? supplier?.contactName ?? null,
    phone: primary?.mobile || primary?.phone || supplier?.phone || null,
    email: order.defaultRecipient || primary?.email || supplier?.email || null,
  };

  return <MobilePurchaseOrderCard order={order} rows={rows} contact={contact} drawingCount={drawingCount} today={stockholmToday()} />;
}
