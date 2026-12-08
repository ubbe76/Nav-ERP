"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Table } from "../ui/Table";
import { StatusPill } from "../ui/StatusPill";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { DateInput } from "../ui/DateInput";
import { Checkbox, Field, Input, Select } from "../ui/Field";
import { SearchPicker } from "../ui/SearchPicker";
import { ListExportLink, ListToolbar, ListMultiFilter, useListNavigation } from "../ui/ListControls";
import { ListTabs } from "../ui/ListTabs";
import { ListMore, useListRows, useListSort } from "../ui/ListRows";
import {
  activeSupplierInvoiceTab,
  SUPPLIER_INVOICE_STAGE_FILTER,
  SUPPLIER_INVOICE_TABS,
  supplierInvoiceStagePill,
  tabStageParam,
  type PayableInvoice,
} from "../../lib/supplierInvoiceStage";
import { stockholmToday } from "../../lib/date";
import { useCan } from "../PermissionsProvider";
import { PayableCheckbox, PayableSelectionBar, usePayableSelection } from "./PayableSelection";
import { useListColumns } from "../ui/ListColumns";
import { HelpLink } from "../ui/HelpLink";
import { apiFetch } from "../../lib/api";
import { documentSekAmounts, SEK } from "../../lib/currency";
import { apiErrorMessage } from "../../lib/errorMessages";
import { formatMoney, formatUnitPrice, round2 } from "../../lib/format";
import { useInvoiceRate } from "../../lib/useExchangeRate";
import { purchaseOrderFallbackRate } from "../../lib/purchaseOrderFallbackRate";
import {
  chargedVatRate,
  supplierDefaultVatCode,
  supplierVatCodeNote,
  vatCodeChargesNoVat,
  vatCodeOptionLabel,
  vatCodesFor,
} from "../../lib/vatCodes";
import { useVatCodes } from "../../lib/useVatCodes";
import {
  PURCHASE_ORDER_STATUS_PILL,
  VAT_RATES,
  type Paged,
  type PurchaseOrder,
  type Supplier,
  type SupplierInvoice,
  type SupplierInvoiceDetail,
} from "../../lib/types";
import shellStyles from "../../components/AppShell.module.css";
import listStyles from "../../app/inkop/ordrar/page.module.css";
import { Form, FormActions, FormError, FormHint, FormNotice, FormRow } from "../ui/Form";
import { UNDERLAG_ACCEPT, uploadUnderlag } from "../documents/UnderlagSection";
import { InvoiceRateField, SekAmountsLine } from "./InvoiceRateField";
import { basisRowsSum, fetchPurchaseOrderBasis, type PreviewRow } from "../../lib/supplierInvoiceBasis";
import { useNewFromQuery } from "../../lib/useNewFromQuery";

// What each tab asks of the user — the flow's next step, in the list.
const TAB_HINT: Record<string, string> = {
  approve: "Öppna fakturan, kontrollera den mot underlaget och tryck Godkänn — då bokförs den och hamnar under Att betala.",
  pay: "Kryssa i fakturorna och välj Skapa betalfil, eller Registrera betalning… för fakturor som redan är betalda i internetbanken.",
  bank: "Betalfilen är skickad till banken. Fakturorna blir betalda när bankens debiteringsavi läses in under Bankfiler, eller med Bekräfta utförd på betalfilen.",
};

const TAB_EMPTY: Record<string, string> = {
  approve: "Inga fakturor att godkänna",
  pay: "Inga fakturor att betala",
  bank: "Inga betalningar väntar på banken",
  paid: "Inga betalda fakturor matchar sökningen",
};

// Att betala's selection works on the open-item shape (PayableSelection).
function payable(invoice: SupplierInvoice): PayableInvoice {
  return {
    id: invoice.id,
    registrationNumber: invoice.registrationNumber,
    supplierId: invoice.supplierId,
    supplierName: invoice.supplierName,
    currency: invoice.currency,
    openAmount: invoice.openAmount ?? 0,
    paymentBatch: invoice.paymentBatch ?? null,
    supplierPaymentMethod: invoice.supplierPaymentMethod ?? null,
  };
}

export function SupplierInvoicesPageClient({
  invoices,
  source,
  pageSize,
  bankMissing,
}: {
  invoices: Paged<SupplierInvoice>;
  source: string;
  pageSize: number;
  bankMissing: boolean;
}) {
  const list = useListRows(invoices, source);
  const sort = useListSort();
  const can = useCan();
  const [modalOpen, setModalOpen] = useState(false);
  // + Ny … from a favourite or a hub link (?ny=1).
  useNewFromQuery(() => setModalOpen(true));
  // Betalningsläge: the tabs are the stage param; stages chosen in the
  // narrow list's chips that are no tab's show as the filter menu instead.
  const { params, setFilter } = useListNavigation();
  const tab = activeSupplierInvoiceTab(params.get("stage"));
  const paying = tab?.key === "pay" && can(["inkop"]);
  const selection = usePayableSelection<PayableInvoice>();
  const today = stockholmToday();

  const view = useListColumns([
    ...(paying ? [{ key: "select", label: "", width: "40px" }] : []),
    // Narrow enough that Öppet fits beside the module panel at 1440 px.
    { key: "registrationNumber", label: "Reg.nr", width: "70px", sortKey: "registrationNumber" },
    { key: "invoiceNumber", label: "Leverantörens fakturanr", width: "1fr", sortKey: "invoiceNumber" },
    { key: "supplierName", label: "Leverantör", width: "1.4fr", sortKey: "supplierName" },
    { key: "invoiceDate", label: "Fakturadatum", width: "90px", sortKey: "invoiceDate" },
    { key: "dueDate", label: "Förfaller", width: "90px", sortKey: "dueDate" },
    { key: "status", label: "Status", width: "170px", sortKey: "status" },
    { key: "grossAmount", label: "Belopp", width: "110px", align: "right" as const, sortKey: "grossAmount" },
    { key: "openAmount", label: "Öppet", width: "110px", align: "right" as const, sortKey: "openAmount" },
  ]);

  return (
    <>
      <div className={shellStyles.topbar}>
        <div>
          <div className={shellStyles.title}>Leverantörsfakturor</div>
          <div className={shellStyles.meta}>{invoices.total.toLocaleString("sv-SE")} fakturor</div>
        </div>
        <div className={shellStyles.topbarActions}>
          <Button type="button" variant="primary" onClick={() => setModalOpen(true)}>
            + Ny leverantörsfaktura
          </Button>
          <HelpLink chapter="inkop" anchor="leverantorsfakturor" label="Hjälp om leverantörsfakturor" />
        </div>
      </div>

      <ListTabs
        tabs={SUPPLIER_INVOICE_TABS}
        active={tab?.key ?? null}
        ariaLabel="Visa leverantörsfakturor"
        onSelect={(key) => {
          const next = SUPPLIER_INVOICE_TABS.find((t) => t.key === key)!;
          selection.clear();
          void setFilter("stage", tabStageParam(next));
        }}
      />

      <ListToolbar placeholder="Sök reg.nr, fakturanr eller leverantör…">
        {tab === null && <ListMultiFilter filter={SUPPLIER_INVOICE_STAGE_FILTER} allLabel="Alla lägen" ariaLabel="Filtrera på betalningsläge" />}
        <ListExportLink endpoint="/api/v1/supplier-invoices/csv" />
        {view.chooser}
      </ListToolbar>

      {tab && TAB_HINT[tab.key] && <FormHint style={{ marginBottom: 12 }}>{TAB_HINT[tab.key]}</FormHint>}
      {paying && bankMissing && (
        <FormNotice>Bankinställningarna är inte klara — be en administratör fylla i Bank under System innan du skapar en betalfil.</FormNotice>
      )}
      {paying && <PayableSelectionBar selection={selection} visibleIds={new Set(list.rows.map((r) => r.id))} bankMissing={bankMissing} />}

      <Table<SupplierInvoice>
        columns={view.columns}
        onColumnResize={view.onColumnResize}
        {...view.reorder}
        rows={list.rows}
        sort={sort}
        sums={{
          grossAmount: (row) => ({ value: Number(row.grossAmount), kind: "money", unit: row.currency }),
          openAmount: (row) => (row.openAmount == null ? null : { value: row.openAmount, kind: "money", unit: row.currency }),
        }}
        emptyText={(tab && TAB_EMPTY[tab.key]) ?? "Inga leverantörsfakturor matchar sökningen"}
        renderCell={(invoice, key) => {
          switch (key) {
            case "select":
              return <PayableCheckbox row={payable(invoice)} selection={selection} />;
            case "dueDate": {
              if (!invoice.dueDate) return "–";
              // Förfallen only while there is something left to pay.
              const open = invoice.paymentStage === "to_pay" || invoice.paymentStage === "in_batch";
              return open && invoice.dueDate < today ? (
                <span style={{ display: "inline-flex", flexDirection: "column", gap: 2, color: "var(--status-stopped-text)", fontWeight: 600 }}>
                  <span>{invoice.dueDate}</span>
                  <span style={{ fontSize: 12 }}>förfallen</span>
                </span>
              ) : (
                invoice.dueDate
              );
            }
            case "openAmount":
              return invoice.openAmount == null ? "–" : `${formatMoney(invoice.openAmount)} ${invoice.currency}`;
            case "registrationNumber":
              return (
                <Link href={`/inkop/leverantorsfakturor/${invoice.id}`} className={listStyles.rowLink}>
                  {invoice.registrationNumber}
                </Link>
              );
            case "invoiceNumber":
              return invoice.invoiceNumber;
            case "supplierName":
              return invoice.supplierName;
            case "invoiceDate":
              return invoice.invoiceDate;
            case "status": {
              // Betalningsläge: Att betala, I betalfil BO-7, Skickad till banken …
              const pill = supplierInvoiceStagePill(invoice.paymentStage, invoice.paymentBatch?.batchNumber);
              return <StatusPill status={pill.status} label={pill.label} compact />;
            }
            case "grossAmount":
              // A foreign invoice shows its own currency and, under it, the SEK
              // value (the booked debt, else gross × rate) — never the two
              // added together.
              if (invoice.currency === SEK) return `${formatMoney(invoice.grossAmount)} ${invoice.currency}`;
              return (
                <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", gap: 2 }}>
                  <span>
                    {formatMoney(invoice.grossAmount)} {invoice.currency}
                  </span>
                  {invoice.grossSekValue == null ? (
                    <span style={{ fontSize: 12, color: "var(--status-delayed-text)" }}>kurs saknas</span>
                  ) : (
                    <span style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>
                      {formatMoney(invoice.grossSekValue)} kr
                    </span>
                  )}
                </span>
              );
            default:
              return null;
          }
        }}
      />

      <ListMore list={list} pageSize={pageSize} />

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Ny leverantörsfaktura">
        <NewSupplierInvoiceForm />
      </Modal>
    </>
  );
}

// Create dialog — the rows (and PO-matching) can be pulled from a received
// purchase order, or left empty and built by hand on the invoice card.
// initialSupplierId/initialOrderId prefill it when opened from the
// Fakturaunderlag worklist (auto-fetches that order's rows).
export function NewSupplierInvoiceForm({
  initialSupplierId,
  initialOrderId,
}: {
  initialSupplierId?: string;
  initialOrderId?: string;
}) {
  const router = useRouter();
  // The supplier the goods were ordered from — it picks the purchase orders
  // to pull the invoice basis from. The invoice is paid to the same supplier
  // unless Betalas till en annan leverantör is ticked (a factoring company,
  // a parent company); the rows stay matched against the order either way.
  const [supplier, setSupplier] = useState<Supplier | null>(null);
  const supplierId = supplier?.id ?? "";
  const [otherPayee, setOtherPayee] = useState(false);
  const [payee, setPayee] = useState<Supplier | null>(null);
  const invoiceSupplier = otherPayee ? payee : supplier;
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [netAmount, setNetAmount] = useState("");
  const [vatAmount, setVatAmount] = useState("");
  const [grossAmount, setGrossAmount] = useState("");
  // Momsen förifylls: Momsbelopp = Nettobelopp × Momssats and Bruttobelopp =
  // netto + moms, until the field is typed in by hand (manuellt vinner).
  // Picking another Momssats is an explicit request, so it recomputes the
  // VAT again — and so does picking another Momskod: a domestic code states
  // its rate, an omvänd/momsfri/import code carries no VAT on the supplier's
  // invoice (Momssats 0 %, Momsbelopp 0).
  const [vatRate, setVatRate] = useState<number>(25);
  const [vatTouched, setVatTouched] = useState(false);
  // Momskod för fakturan (every row without a code of its own and the
  // remainder follow it). Starts as the supplier's Momskod (förval), else the
  // one derived from its country; "" = the API picks that itself.
  const { codes: vatCodes } = useVatCodes();
  const [vatCodeId, setVatCodeId] = useState("");
  const [grossTouched, setGrossTouched] = useState(false);
  // Valuta: a supplier in another currency than SEK invoices in it. The Kurs is
  // looked up for the Fakturadatum (Riksbanken, or an own rate from Ekonomi →
  // Valutakurser) until it is typed in; a changed date or supplier looks it up
  // again. Only a rate typed in is sent — otherwise the API does the same
  // lookup itself and records where the rate came from.
  const invoiceCurrency = invoiceSupplier?.currency.trim().toUpperCase() ?? SEK;
  const foreignCurrency = invoiceSupplier !== null && invoiceCurrency !== SEK;
  const [note, setNote] = useState("");
  // Underlag — the supplier's invoice as PDF/scan, uploaded right after the
  // invoice is created (the file needs the new LF's id).
  const [files, setFiles] = useState<File[]>([]);
  // Invoice basis pulled from a received purchase order (fakturaunderlag).
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState("");
  const [qtyBasis, setQtyBasis] = useState<"received" | "ordered">("received");
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  // The order the rows were fetched from — what the invoice is matched to,
  // whatever the select shows now. Changing the order or Antal drops the rows
  // (and the Nettobelopp the rows filled in, if it was not touched since).
  const [basisOrderId, setBasisOrderId] = useState("");
  const basisSeq = useRef(0);
  const netAmountNow = useRef("");
  const basisNetFilled = useRef<string | null>(null);
  // Valuta, continued: with basis from a purchase order the API falls back on
  // that order's rate when the date has none — the field shows it too.
  const basisOrder = previewRows.length > 0 ? (orders.find((o) => o.id === basisOrderId) ?? null) : null;
  const invoiceRate = useInvoiceRate({
    currency: foreignCurrency ? invoiceCurrency : null,
    date: invoiceDate,
    fallbackRate: purchaseOrderFallbackRate(basisOrder, foreignCurrency ? invoiceCurrency : null),
  });
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // An order id to auto-select + auto-fetch once its supplier's orders load
  // (set when the dialog is opened from the Fakturaunderlag worklist).
  const pendingOrderRef = useRef<string | null>(initialOrderId ?? null);

  // Resolve initialSupplierId once on mount — the Fakturaunderlag worklist
  // only has the id, so the full Supplier is fetched to preselect the picker.
  useEffect(() => {
    if (!initialSupplierId) return;
    apiFetch<Supplier>(`/api/v1/suppliers/${initialSupplierId}`)
      .then((s) => setSupplier(s))
      .catch(() => setError("Kunde inte hämta leverantören att förifylla"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The invoice's supplier decides the Momskod: its own förval when it has
  // one that can still be used, else the code derived from its country
  // (Sverige ⇒ svensk moms, annat EU-land ⇒ omvänd moms på varor, övriga ⇒
  // varor utanför EU). The Momssats follows the code.
  const invoiceSupplierId = invoiceSupplier?.id;
  useEffect(() => {
    if (!invoiceSupplier || vatCodes.length === 0) {
      setVatCodeId("");
      return;
    }
    const usable = vatCodesFor(vatCodes, "purchase");
    const own = invoiceSupplier.defaultVatCodeId
      ? usable.find((code) => code.id === invoiceSupplier.defaultVatCodeId)
      : undefined;
    const derived = usable.find((code) => code.code === supplierDefaultVatCode(invoiceSupplier.country || "SE"));
    const next = own ?? derived;
    setVatCodeId(next?.id ?? "");
    setVatRate(next ? chargedVatRate(next.code) : 25);
    setVatTouched(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoiceSupplierId, vatCodes]);

  const pickedVatCode = vatCodes.find((code) => code.id === vatCodeId);
  // Omvänd moms, momsfritt and goods from outside the EU: the supplier charges
  // no VAT, so Momssats is locked to 0 % (a Momsbelopp typed in by hand would
  // be refused when the invoice is approved) and the note says why.
  const vatRateLocked = pickedVatCode !== undefined && vatCodeChargesNoVat(pickedVatCode.code);
  const vatCodeNote = pickedVatCode ? supplierVatCodeNote(pickedVatCode.code) : null;
  // The invoice's supplier with another currency than SEK but land Sverige —
  // the country (which derives the förvalda momskod) is probably wrong.
  const supplierCountryWarning =
    invoiceSupplier !== null &&
    invoiceSupplier.currency.trim().toUpperCase() !== "SEK" &&
    invoiceSupplier.country.trim().toUpperCase() === "SE";

  netAmountNow.current = netAmount;
  const rateNumber = Number(invoiceRate.rate.replace(",", "."));
  const sekPreview =
    foreignCurrency && Number.isFinite(rateNumber) && rateNumber > 0 && grossAmount.trim() !== ""
      ? documentSekAmounts({
          rate: rateNumber,
          grossAmount: Number(grossAmount) || 0,
          vatAmount: Number(vatAmount) || 0,
          rows: [],
        })
      : null;

  useEffect(() => {
    const net = Number(netAmount);
    const hasNet = netAmount.trim() !== "" && Number.isFinite(net);
    let vat = Number(vatAmount);
    if (!vatTouched) {
      vat = hasNet ? round2((net * vatRate) / 100) : 0;
      setVatAmount(hasNet ? String(vat) : "");
    }
    if (!grossTouched) {
      setGrossAmount(hasNet ? String(round2(net + (Number.isFinite(vat) ? vat : 0))) : "");
    }
  }, [netAmount, vatAmount, vatRate, vatTouched, grossTouched]);

  // Load the supplier's inlevererade orders whenever the supplier changes.
  useEffect(() => {
    setSelectedOrderId("");
    dropBasis();
    setOrders([]);
    if (!supplierId) return;
    let cancelled = false;
    apiFetch<Paged<PurchaseOrder>>(
      `/api/v1/purchase-orders?supplierId=${supplierId}&status=received,partially_received,closed&limit=1000`
    )
      .then((res) => {
        if (cancelled) return;
        setOrders(res.rows);
        // Prefill flow: select + fetch the passed-in order once, if present.
        const pending = pendingOrderRef.current;
        if (pending && res.rows.some((o) => o.id === pending)) {
          setSelectedOrderId(pending);
          void fetchBasis(pending);
        }
        pendingOrderRef.current = null;
      })
      .catch(() => {
        if (!cancelled) setOrders([]);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supplierId]);

  // Pull the selected order's rows as invoice lines. Mottaget = only received
  // rows, at the received quantity; Beställt = all rows, ordered quantity.
  async function fetchBasis(orderId = selectedOrderId) {
    if (!orderId) return;
    setError(null);
    const seq = ++basisSeq.current;
    try {
      const built = await fetchPurchaseOrderBasis(orderId, qtyBasis);
      if (seq !== basisSeq.current) return;
      setPreviewRows(built);
      setBasisOrderId(orderId);
      // Fill the net amount from the row sum when it is still empty — the
      // VAT and gross follow from it (see the prefill effect above). Read
      // when the answer lands: a figure typed meanwhile wins.
      if (isEmptyAmount(netAmountNow.current)) {
        const filled = String(basisRowsSum(built));
        basisNetFilled.current = filled;
        setNetAmount(filled);
      }
    } catch (err) {
      if (seq === basisSeq.current) setError(apiErrorMessage(err, "Kunde inte hämta orderraderna"));
    }
  }

  // The rows belong to the order and Antal they were fetched with — a change
  // of either drops them, and the net amount they filled in unless it was
  // edited since. A fetch on its way is cancelled.
  function dropBasis() {
    basisSeq.current++;
    setPreviewRows([]);
    setBasisOrderId("");
    if (basisNetFilled.current !== null && netAmountNow.current === basisNetFilled.current) setNetAmount("");
    basisNetFilled.current = null;
  }

  function removePreviewRow(id: string) {
    setPreviewRows((rows) => rows.filter((r) => r.id !== id));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!supplierId) {
      setError("Välj en leverantör");
      return;
    }
    if (!invoiceSupplier) {
      setError("Välj leverantören som fakturan ska betalas till");
      return;
    }
    if (foreignCurrency && invoiceRate.typedInvalid) {
      setError("Ange en kurs större än 0 — eller välj Använd kursen för fakturadatumet");
      return;
    }
    setError(null);
    setPending(true);
    try {
      const invoice = await apiFetch<SupplierInvoiceDetail>("/api/v1/supplier-invoices", {
        method: "POST",
        body: JSON.stringify({
          supplierId: invoiceSupplier.id,
          invoiceNumber,
          invoiceDate,
          dueDate: dueDate.trim() || undefined,
          netAmount: netAmount.trim() ? Number(netAmount) : 0,
          vatAmount: vatAmount.trim() ? Number(vatAmount) : 0,
          grossAmount: grossAmount.trim() ? Number(grossAmount) : 0,
          note: note.trim() || undefined,
          purchaseOrderId: previewRows.length > 0 && basisOrderId ? basisOrderId : undefined,
          vatCodeId: vatCodeId || undefined,
          // Only a rate typed in; otherwise the API looks it up for the date.
          exchangeRate:
            foreignCurrency && invoiceRate.touched && invoiceRate.rate.trim() !== "" ? rateNumber : undefined,
          rows: previewRows.map((r) => ({
            description: r.description,
            articleId: r.articleId,
            quantity: r.quantity,
            unitPrice: r.unitPrice,
            // No code of its own: the row follows the invoice's Momskod. The
            // header's Momsbelopp is what is booked.
            purchaseOrderRowId: r.purchaseOrderRowId,
          })),
        }),
      });
      // The invoice exists now — a failed upload must not keep the dialog
      // open (a resubmit would hit the duplicate-number check). The card
      // shows the problem and has its own upload.
      let uploadFailed = false;
      for (const file of files) {
        try {
          await uploadUnderlag(`/api/v1/supplier-invoices/${invoice.id}/files`, file);
        } catch {
          uploadFailed = true;
        }
      }
      router.push(`/inkop/leverantorsfakturor/${invoice.id}${uploadFailed ? "?underlag=fel" : ""}`);
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte skapa fakturan"));
      setPending(false);
    }
  }

  return (
    <Form onSubmit={submit}>
      <FormError>{error}</FormError>

      <Field label="Leverantör" htmlFor="invoiceSupplier">
        <SearchPicker
          id="invoiceSupplier"
          endpoint="/api/v1/suppliers"
          value={supplier}
          onChange={setSupplier}
          formatLabel={(s) => `${s.supplierNumber} — ${s.name}`}
          placeholder="Sök leverantörnummer eller namn…"
          emptyText="Inga leverantörer matchar sökningen"
        />
      </Field>

      {/* Hämta fakturaunderlag från en inlevererad inköpsorder */}
      {supplierId && orders.length > 0 && (
        <>
          <FormRow>
            <Field label="Hämta underlag från inköpsorder" htmlFor="invoiceOrder">
              <Select
                id="invoiceOrder"
                value={selectedOrderId}
                onChange={(e) => {
                  setSelectedOrderId(e.target.value);
                  dropBasis();
                }}
              >
                <option value="">— Ingen —</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.orderNumber} · {PURCHASE_ORDER_STATUS_PILL[o.status].label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Antal" htmlFor="invoiceQtyBasis">
              <Select
                id="invoiceQtyBasis"
                value={qtyBasis}
                onChange={(e) => {
                  setQtyBasis(e.target.value as "received" | "ordered");
                  dropBasis();
                }}
              >
                <option value="received">Mottaget antal</option>
                <option value="ordered">Beställt antal</option>
              </Select>
            </Field>
          </FormRow>
          <div>
            <Button type="button" variant="secondary" disabled={!selectedOrderId} onClick={() => fetchBasis()}>
              Hämta orderrader
            </Button>
          </div>
        </>
      )}
      {supplierId && orders.length === 0 && (
        <FormHint attached>Leverantören har inga inlevererade inköpsorder att hämta från.</FormHint>
      )}

      {supplierId && (
        <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <Checkbox checked={otherPayee} onChange={(e) => setOtherPayee(e.target.checked)} />
          <span>Betalas till en annan leverantör</span>
        </label>
      )}
      {supplierId && otherPayee && (
        <Field label="Betalas till" htmlFor="invoicePayee">
          <SearchPicker
            id="invoicePayee"
            endpoint="/api/v1/suppliers"
            value={payee}
            onChange={setPayee}
            formatLabel={(s) => `${s.supplierNumber} — ${s.name}`}
            placeholder="Sök leverantörnummer eller namn…"
            emptyText="Inga leverantörer matchar sökningen"
          />
          <FormHint>Raderna förblir matchade mot inköpsordern.</FormHint>
        </Field>
      )}

      {previewRows.length > 0 && (
        <Table<PreviewRow>
          columns={[
            { key: "description", label: "Beskrivning", width: "1.4fr" },
            { key: "quantity", label: "Antal", width: "90px", align: "right" },
            { key: "unitPrice", label: "À-pris", width: "110px", align: "right" },
            { key: "lineAmount", label: "Belopp", width: "120px", align: "right" },
            { key: "id", label: "", width: "90px", align: "right" },
          ]}
          rows={previewRows}
          renderCell={(row, key) => {
            switch (key) {
              case "quantity":
                return row.quantity;
              case "unitPrice":
                return formatUnitPrice(String(row.unitPrice));
              case "lineAmount":
                return formatMoney(String(round2(row.quantity * row.unitPrice)));
              case "id":
                return (
                  <Button type="button" size="small" variant="danger" onClick={() => removePreviewRow(row.id)}>
                    Ta bort
                  </Button>
                );
              default:
                return row[key as keyof PreviewRow] as string;
            }
          }}
        />
      )}

      <FormRow>
        <Field label="Leverantörens fakturanummer" htmlFor="invoiceNumber">
          <Input
            id="invoiceNumber"
            size="md"
            required
            maxLength={50}
            value={invoiceNumber}
            onChange={(e) => setInvoiceNumber(e.target.value)}
          />
        </Field>
        <Field label="Fakturadatum" htmlFor="invoiceDate">
          <DateInput id="invoiceDate" size="sm" required value={invoiceDate} onValueChange={setInvoiceDate} />
        </Field>
      </FormRow>

      {foreignCurrency && (
        <>
          <FormHint>
            Leverantören fakturerar i {invoiceCurrency} — ange beloppen i {invoiceCurrency}. Kursen räknar om dem till
            SEK, och fakturan bokförs i SEK när den godkänns.
          </FormHint>
          <InvoiceRateField id="invoiceRate" currency={invoiceCurrency} invoiceRate={invoiceRate} />
        </>
      )}

      <FormRow>
        <Field label="Förfallodatum" htmlFor="dueDate">
          <DateInput id="dueDate" size="sm" value={dueDate} onValueChange={setDueDate} />
        </Field>
        <Field label={`Nettobelopp${foreignCurrency ? ` (${invoiceCurrency})` : ""}`} htmlFor="netAmount">
          <Input id="netAmount" type="number" step="0.01" size="sm" value={netAmount} onChange={(e) => setNetAmount(e.target.value)} />
        </Field>
      </FormRow>

      <Field label="Momskod" htmlFor="vatCodeId">
        <Select
          id="vatCodeId"
          value={vatCodeId}
          onChange={(e) => {
            const picked = vatCodes.find((code) => code.id === e.target.value);
            setVatCodeId(e.target.value);
            if (picked) setVatRate(chargedVatRate(picked.code));
            setVatTouched(false);
          }}
        >
          <option value="">Leverantörens förval</option>
          {vatCodesFor(vatCodes, "purchase", vatCodeId).map((code) => (
            <option key={code.id} value={code.id}>
              {vatCodeOptionLabel(code)}
            </option>
          ))}
        </Select>
        {vatCodeNote && <FormHint>{vatCodeNote}</FormHint>}
      </Field>
      {supplierCountryWarning && (
        <FormNotice>
          Leverantören har annan valuta än SEK men land Sverige — kontrollera landet på leverantörskortet.
        </FormNotice>
      )}

      <FormRow>
        <Field label="Momssats" htmlFor="vatRate">
          <Select
            id="vatRate"
            size="xs"
            value={String(vatRateLocked ? 0 : vatRate)}
            disabled={vatRateLocked}
            onChange={(e) => {
              setVatRate(Number(e.target.value));
              setVatTouched(false);
            }}
          >
            {VAT_RATES.map((rate) => (
              <option key={rate} value={String(rate)}>
                {rate} %
              </option>
            ))}
          </Select>
          {vatRateLocked && <FormHint>Låst till 0 % — momskoden tar ingen debiterad moms.</FormHint>}
        </Field>
        <Field label={`Momsbelopp${foreignCurrency ? ` (${invoiceCurrency})` : ""}`} htmlFor="vatAmount">
          <Input
            id="vatAmount"
            type="number"
            step="0.01"
            size="sm"
            value={vatAmount}
            onChange={(e) => {
              setVatTouched(true);
              setVatAmount(e.target.value);
            }}
          />
        </Field>
      </FormRow>

      {vatRateLocked && Number(vatAmount) !== 0 && vatAmount.trim() !== "" && (
        <FormNotice>
          Momsbelopp ska vara 0 med den här momskoden — fakturan kan annars inte godkännas. Välj en svensk momskod om
          leverantören har debiterat moms.
        </FormNotice>
      )}

      <FormRow>
        <Field label={`Bruttobelopp${foreignCurrency ? ` (${invoiceCurrency})` : ""}`} htmlFor="grossAmount">
          <Input
            id="grossAmount"
            type="number"
            step="0.01"
            size="sm"
            value={grossAmount}
            onChange={(e) => {
              setGrossTouched(true);
              setGrossAmount(e.target.value);
            }}
          />
        </Field>
      </FormRow>

      {sekPreview && <SekAmountsLine amounts={sekPreview} label="I SEK vid godkännande" />}

      <Field label="Notering" htmlFor="invoiceNote">
        <Input id="invoiceNote" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>

      <Field label="Underlag — leverantörens faktura (PDF/bild)" htmlFor="invoiceFiles">
        <input
          id="invoiceFiles"
          type="file"
          multiple
          accept={UNDERLAG_ACCEPT}
          onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
        />
        {/* Not `attached`: that offset is sized for text inputs and overlaps
            the browser's taller native file picker. */}
        <FormHint>PDF, JPEG eller PNG, max 20 MB per fil. Sparas som räkenskapsinformation på fakturan.</FormHint>
      </Field>

      <FormError>{error}</FormError>
      <FormActions>
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Skapar…" : "Skapa faktura"}
        </Button>
      </FormActions>
    </Form>
  );
}

function isEmptyAmount(value: string): boolean {
  return value.trim() === "" || Number(value) === 0;
}
