import { PalletCardButton } from "../documents/PalletCardButton";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "../AppShell";
import { SplitView } from "../split/SplitView";
import { SalesOrderDetail } from "./SalesOrderDetail";
import { MailSection, type SendButtonConfig } from "../mail/MailSection";
import { AuditTrailSection } from "../system/AuditTrailSection";
import { Table } from "../ui/Table";
import { UndoDeliveryButton } from "../sales/UndoDeliveryDialog";
import { BookTransportButton } from "../shipping/BookTransportButton";
import { apiGet } from "../../lib/api";
import { salesDocumentKind, salesDocumentPath, type SalesDocumentKind } from "../../lib/salesDocumentKind";
import { countDrawings, getDefaultRecipient, getDocumentEmails } from "../../lib/mail";
import type {
  Customer,
  CustomerDeliveryAddress,
  RegisterEntry,
  SalesDelivery,
  SalesOrder,
  SalesOrderRow,
  StockLocation,
} from "../../lib/types";
import { HelpLink } from "../ui/HelpLink";
import { documentLanguageOf } from "../../lib/documentLanguage";
import { DeviationsSection } from "../quality/DeviationsSection";
import { SupplyTab } from "./SupplyTab";
import { formatStockholmDate, formatStockholmDateTime } from "../../lib/date";
import { round2 } from "../../lib/format";

// Ångra utleverans: a följesedel whose rows are all undone.
function isUndone(delivery: SalesDelivery) {
  return delivery.rowCount > 0 && delivery.undoneRowCount === delivery.rowCount;
}

// The kundorder card and the offert card are the same component on two routes
// (/forsaljning/offerter/:id, /forsaljning/ordrar/:id); a record opened on the
// wrong route is redirected to the right one before anything else is fetched.
export async function SalesOrderCardPage({ id, route }: { id: string; route: SalesDocumentKind }) {
  const params = { id };
  const cookieHeader = (await headers()).get("cookie") ?? undefined;

  const order = await apiGet<SalesOrder>(`/api/v1/sales-orders/${params.id}`, cookieHeader).catch(() => null);
  if (!order) notFound();
  // When this render read the order — Försörjning reads its tree again on
  // every refresh of the card (router.refresh() renders this again).
  const cardReadAt = String(Date.now());
  const kind = order.documentKind ?? salesDocumentKind(order);
  if (kind !== route) redirect(salesDocumentPath(kind, order.id));
  // Offertnumret (OF-…) is the document number of a quote; after Bekräfta the
  // order has its own KO number and the OF number is a reference.
  const quoteNumber = order.quoteNumber ?? null;
  const fromQuote = kind === "order" && quoteNumber !== null && quoteNumber !== order.orderNumber ? quoteNumber : null;
  const docLabel = kind === "quote" ? "Offert" : "Kundorder";
  const number = kind === "quote" ? (quoteNumber ?? order.orderNumber) : order.orderNumber;

  const [rows, locations, emails, customer, deliveryAddresses, deliveries, freightStatus] = await Promise.all([
    apiGet<SalesOrderRow[]>(`/api/v1/sales-orders/${params.id}/rows`, cookieHeader),
    apiGet<StockLocation[]>("/api/v1/stock/locations", cookieHeader),
    getDocumentEmails(order.id, cookieHeader),
    apiGet<Customer>(`/api/v1/customers/${order.customerId}`, cookieHeader).catch(() => null),
    apiGet<CustomerDeliveryAddress[]>(`/api/v1/customers/${order.customerId}/delivery-addresses`, cookieHeader).catch(
      () => [] as CustomerDeliveryAddress[]
    ),
    apiGet<SalesDelivery[]>(`/api/v1/sales-orders/${params.id}/deliveries`, cookieHeader),
    // Frakt: "Boka transport" per följesedel only when freight is enabled.
    apiGet<{ enabled: boolean }>("/api/v1/freight-settings/status", cookieHeader).catch(() => ({ enabled: false })),
  ]);
  const [deliveryTerms, paymentTerms, carriers] = await Promise.all([
    apiGet<RegisterEntry[]>("/api/v1/delivery-terms", cookieHeader),
    apiGet<RegisterEntry[]>("/api/v1/payment-terms", cookieHeader),
    apiGet<RegisterEntry[]>("/api/v1/carriers", cookieHeader),
  ]);
  const defaultTo = await getDefaultRecipient("customers", order.customerId, customer?.email ?? null, cookieHeader);
  const drawingCount = await countDrawings(rows.map((r) => r.articleId), cookieHeader);

  // The quote is only sent while it IS a quote; the order confirmation only
  // from the order card — a quote has no confirmation buttons (Bekräfta
  // makes it an order first).
  const sendButtons: SendButtonConfig[] = [];
  // Dokument på engelska (#7): the mail defaults follow the customer's language.
  const documentLanguage = documentLanguageOf(order.customerLanguage);
  // E-postmallar: the order's own values for {kund} and {kontakt}.
  const mailParty = { customer: order.customerName, contact: order.customerReference };
  const orderSum = rows.reduce(
    (sum, r) => sum + Number(r.quantityOrdered) * Number(r.unitPrice) * (1 - Number(r.discountPercent) / 100),
    0
  );
  if (order.status === "quote" || order.status === "ordered") {
    sendButtons.push({
      label: "Skicka offert",
      modalTitle: `Skicka offert ${quoteNumber ?? order.orderNumber} via e-post`,
      endpoint: `/api/v1/sales-orders/${order.id}/send-email`,
      mail: {
        kind: "quote",
        language: documentLanguage,
        values: {
          ...mailParty,
          number: quoteNumber ?? order.orderNumber,
          // {belopp} on a quote: the order's Summa (excl. moms), as on the card.
          amount: { value: round2(orderSum), currency: order.currency },
          validUntil: order.quoteValidUntil ?? null,
        },
      },
      extraBody: { variant: "quote" },
    });
  }
  if (kind === "order" && order.status !== "cancelled") {
    sendButtons.push({
      label: "Skicka orderbekräftelse",
      modalTitle: `Skicka orderbekräftelse ${order.orderNumber} via e-post`,
      endpoint: `/api/v1/sales-orders/${order.id}/send-email`,
      mail: {
        kind: "orderConfirmation",
        language: documentLanguage,
        values: {
          ...mailParty,
          number: order.orderNumber,
          deliveryDate: order.expectedDeliveryDate,
          // {offertnummer}: the quote the order came from (confirmed or Skapa kundorder).
          quoteNumber: fromQuote ?? order.sourceQuote?.quoteNumber ?? null,
        },
      },
      extraBody: { variant: "confirmation" },
    });
  }
  // The invoice exists once the order is invoiced. Its email goes to the
  // customer's invoice email when one is set.
  if (order.status === "invoiced" && order.invoiceNumber) {
    sendButtons.push({
      label: "Skicka faktura",
      modalTitle: `Skicka faktura ${order.invoiceNumber} via e-post`,
      endpoint: `/api/v1/sales-orders/${order.id}/send-invoice-email`,
      mail: { kind: "invoice", language: documentLanguage, values: { ...mailParty, number: order.invoiceNumber } },
      to: customer?.invoiceEmail ?? undefined,
    });
  }

  return (
    <AppShell>
      {/* Lista och kort: the function's narrow list beside the card. */}
      <SplitView list={route === "quote" ? "/forsaljning/offerter" : "/forsaljning/ordrar"} selectedId={params.id} renderedAt={Date.now()}>
        <SalesOrderDetail
          order={order}
          rows={rows}
          locations={locations}
          deliveryAddresses={deliveryAddresses}
          registers={{ deliveryTerms, paymentTerms, carriers }}
          freightEnabled={freightStatus.enabled}
          pageTitle={`${docLabel} ${number}`}
          number={number}
          note={
            <>
              {fromQuote && `Skapad från offert ${fromQuote} · `}Rev {order.revision} · {order.currency}
              {order.invoiceNumber &&
                ` · Faktura ${order.invoiceNumber}${order.invoicedAt ? ` (${formatStockholmDate(order.invoicedAt)})` : ""}`}
            </>
          }
          help={
            <HelpLink
              chapter="forsaljning"
              anchor={kind === "quote" ? "offerter" : "kundorder"}
              label={kind === "quote" ? "Hjälp om offerter" : "Hjälp om kundorder"}
            />
          }
          tabs={[
            ...(kind === "order"
              ? [
                  {
                    key: "leverans",
                    label: "Leverans",
                    count: deliveries.length || null,
                    node:
                      deliveries.length > 0 ? (
            <Table<SalesDelivery>
              columns={[
                { key: "deliveryNumber", label: "Följesedel", width: "160px" },
                { key: "deliveredAt", label: "Datum", width: "180px" },
                { key: "rowCount", label: "Rader", width: "100px", align: "right" },
                { key: "shipment", label: "Frakt", width: "1.4fr" },
                { key: "id", label: "", width: "1fr", align: "right" },
              ]}
              rows={deliveries}
              renderCell={(row, key) => {
                switch (key) {
                  case "deliveryNumber":
                    return isUndone(row) ? (
                      <span>
                        {row.deliveryNumber}{" "}
                        <span style={{ background: "var(--status-stopped-bg)", color: "var(--status-stopped-text)", padding: "1px 8px", borderRadius: "var(--radius-control-sm)", fontSize: 12, fontWeight: 600 }}>
                          Ångrad
                        </span>
                      </span>
                    ) : (
                      row.deliveryNumber
                    );
                  case "deliveredAt":
                    return formatStockholmDateTime(row.deliveredAt);
                  case "rowCount":
                    return row.rowCount;
                  case "shipment":
                    return isUndone(row) ? null : (
                      <BookTransportButton
                        deliveryId={row.id}
                        shipment={row.shipment}
                        enabled={freightStatus.enabled}
                        carriers={carriers}
                        defaultCarrierId={order.carrierId ?? customer?.carrierId ?? null}
                      />
                    );
                  case "id":
                    return (
                      <span style={{ display: "inline-flex", gap: 12, alignItems: "center" }}>
                        <a href={`/api/v1/deliveries/${row.id}/pdf`} target="_blank" rel="noopener noreferrer">
                          PDF
                        </a>
                        {!(isUndone(row)) && <PalletCardButton deliveryId={row.id} />}
                        {!(isUndone(row)) && (
                          <UndoDeliveryButton orderId={order.id} deliveryId={row.id} orderStatus={order.status} />
                        )}
                      </span>
                    );
                  default:
                    return null;
                }
              }}
            />
                      ) : (
                        <p>Inga följesedlar än.</p>
                      ),
                  },
                ]
              : []),
            // Försörjning (KO → TO → inköp etapp 6): Att göra and the
            // Strukturvy for an order something can be made or bought for.
            ...(kind === "order" && (order.status === "confirmed" || order.status === "in_production")
              ? [{ key: "forsorjning", label: "Försörjning", node: <SupplyTab salesOrderId={order.id} refreshKey={cardReadAt} /> }]
              : []),
            {
              key: "dokument",
              label: "Dokument",
              node: (
        <MailSection
          emails={emails}
          defaultTo={defaultTo}
          sendButtons={sendButtons}
          documentLanguage={documentLanguage}
          configurationPrices={
            rows.some((r) => r.configuration !== null)
              ? { defaultChecked: customer?.showConfigurationPrices ?? false }
              : undefined
          }
          pdfLinks={
            order.status === "lost"
              ? []
              : [
            { label: "Offert (PDF)", href: `/api/v1/sales-orders/${order.id}/pdf?variant=quote`, configurationPrices: true },
            // Only on the order card — a quote has neither an order
            // confirmation nor anything to pick.
            ...(kind === "order"
              ? [
                  {
                    label: "Orderbekräftelse (PDF)",
                    href: `/api/v1/sales-orders/${order.id}/pdf?variant=confirmation`,
                    configurationPrices: true,
                  },
                  { label: "Plocklista (PDF)", href: `/api/v1/sales-orders/${order.id}/pick-list` },
                ]
              : []),
            ...(order.status === "invoiced" && order.invoiceNumber
              ? [{ label: "Faktura (PDF)", href: `/api/v1/sales-orders/${order.id}/invoice-pdf` }]
              : []),
          ]}
          showDocumentColumn
          drawingCount={drawingCount}
        />
              ),
            },
            ...(kind === "order"
              ? [
                  {
                    key: "avvikelser",
                    label: "Avvikelser",
                    node: (
                      <DeviationsSection
            filter={{ salesOrderId: order.id }}
            newDeviation={{ type: "customer", customerId: order.customerId, salesOrderId: order.id }}
            buttonLabel="Ny reklamation"
          />
                    ),
                  },
                ]
              : []),
            {
              key: "historik",
              label: "Historik",
              node: (
        <AuditTrailSection
          entityType="sales_order"
          entityId={order.orderNumber}
          alsoEntityId={quoteNumber && quoteNumber !== order.orderNumber ? quoteNumber : undefined}
        />
              ),
            },
          ]}
        />
      </SplitView>
    </AppShell>
  );
}
