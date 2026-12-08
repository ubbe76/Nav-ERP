"use client";

import { CostCenterSelect, ProjectSelect, DimensionFields, NO_OBJECT } from "../economy/DimensionSelect";
import { VerificationRef } from "../economy/VerificationRef";
import { dimensionText, headerDimensionFields, useDimensions } from "../../lib/dimensions";
import { confirmDelete, confirmDialog } from "../../lib/confirm";
import { useUnsavedGuard } from "../../lib/unsavedGuard";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Table } from "../ui/Table";
import { SectionHeading } from "../ui/SectionHeading";
import { Button } from "../ui/Button";
import { StatusPill } from "../ui/StatusPill";
import { DateInput } from "../ui/DateInput";
import { Field, Input, Select } from "../ui/Field";
import { ArticlePicker } from "../ui/ArticlePicker";
import { SearchPicker } from "../ui/SearchPicker";
import { API_URL, apiFetch } from "../../lib/api";
import { documentRateSourceText, documentSekAmounts, formatRate, SEK } from "../../lib/currency";
import { apiErrorMessage } from "../../lib/errorMessages";
import { formatMoney, formatUnitPrice, formatQuantity } from "../../lib/format";
import { useInvoiceRate } from "../../lib/useExchangeRate";
import { purchaseOrderFallbackRate } from "../../lib/purchaseOrderFallbackRate";
import {
  isVatCode,
  supplierVatCodeNote,
  vatCodeChargesNoVat,
  vatCodeEntry,
  vatCodeOptionLabel,
  vatCodesFor,
  type VatCodeView,
} from "../../lib/vatCodes";
import {
  type Article,
  type Paged,
  type PriceHistoryEntry,
  type SupplierInvoiceDetail,
  type SupplierInvoicePaymentEntry,
  type SupplierInvoiceRow,
} from "../../lib/types";
import { Card } from "../ui/Card";
import { Form, FormActions, FormError, FormHint, FormNotice, FormRow, FormStack } from "../ui/Form";
import { GatedLink } from "../ui/GatedLink";
import { StatusStepper } from "../documents/StatusStepper";
import { supplierInvoiceNextStep, supplierInvoiceSteps } from "../../lib/supplierInvoiceStage";
import { SupplierPaymentDialog } from "./SupplierPaymentDialog";
import { AuditTrailSection } from "../system/AuditTrailSection";
import { PaymentReferenceSection } from "../banking/PaymentReferenceSection";
import { UnderlagSection } from "../documents/UnderlagSection";
import { InvoiceRateField, SekAmountsLine } from "./InvoiceRateField";

// A cancelled (makulerad) payment reads as struck through, like an undone
// receipt or report elsewhere — the Makulerad pill alone is just another colour.
const CANCELLED_TEXT = { color: "var(--color-text-muted)", textDecoration: "line-through" } as const;

export function SupplierInvoiceCard({
  invoice,
  canOpenVerifications,
  vatCodes,
}: {
  invoice: SupplierInvoiceDetail;
  // Momskoder: the company's codes (GET /vat-codes) for the header's and the
  // rows' Momskod selects. Empty when the list could not be read — the
  // invoice's own codes still show.
  vatCodes: VatCodeView[];
  // The whole /verifications surface (and the page behind the Verifikat
  // link) is admin-only in the API, so the link is only rendered for admins
  // — resolved server-side in page.tsx.
  canOpenVerifications: boolean;
}) {
  const router = useRouter();
  // Set by the Ny leverantörsfaktura dialog when the invoice was created but
  // an underlag upload failed.
  const uploadFailed = useSearchParams().get("underlag") === "fel";
  // Header and rows are only editable in Utkast.
  const editable = invoice.status === "draft";
  // Valuta: an invoice in another currency than SEK carries a rate and is
  // booked in SEK at it. "Riksbanken 2026-10-23. Källa: Sveriges Riksbank".
  const foreign = invoice.currency !== SEK;
  const rateSourceText = documentRateSourceText(invoice.exchangeRateSource, invoice.exchangeRateDate);
  const rateSourceLabel = rateSourceText
    ? invoice.exchangeRateSource === "riksbank"
      ? `${rateSourceText}. Källa: Sveriges Riksbank`
      : rateSourceText
    : null;
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  // Godkänn books the STORED draft (webbgranskningen 2026-11-11): a header
  // changed but not saved (moms 250, another momskod, a rate, another
  // supplier) was booked as it was stored, and only Avbryt (an omföring) and
  // a new invoice could undo it. The header saves first; a filled-in row not
  // yet added stops Godkänn; leaving the page asks.
  const [headerDirty, setHeaderDirty] = useState(false);
  const headerSave = useRef<(() => Promise<string | null>) | null>(null);
  const [addRowFilled, setAddRowFilled] = useState(false);
  useUnsavedGuard(editable && (headerDirty || addRowFilled));
  const approveBlocker = addRowFilled ? "Lägg till eller töm raden under tabellen först." : null;
  const dims = useDimensions();
  const showObjects =
    dims.allCostCenters.length > 0 || dims.allProjects.length > 0 || invoice.rows.some((r) => r.costCenter || r.project);

  async function statusAction(action: "approve" | "cancel") {
    if (action === "approve" && approveBlocker) return setError(approveBlocker);
    if (
      action === "cancel" &&
      !(await confirmDialog(
        invoice.status === "approved"
          ? "Avbryta fakturan? Bokföringen omförs med ett nytt verifikat, och en avbruten faktura kan inte öppnas igen."
          : "Avbryta fakturautkastet? En avbruten faktura kan inte öppnas igen.",
        { confirmLabel: "Avbryt faktura", danger: true }
      ))
    ) {
      return;
    }
    setError(null);
    setPending(true);
    try {
      if (action === "approve" && headerDirty && headerSave.current) {
        const failed = await headerSave.current();
        if (failed) return setError(failed);
      }
      await apiFetch(`/api/v1/supplier-invoices/${invoice.id}/${action}`, { method: "POST" });
      router.refresh();
    } catch (err) {
      setError(apiErrorMessage(err, "Åtgärden misslyckades"));
    } finally {
      setPending(false);
    }
  }

  async function removeRow(row: SupplierInvoiceRow) {
    if (!(await confirmDelete(`Ta bort raden "${row.description}"?`))) return;
    setError(null);
    setPending(true);
    try {
      await apiFetch(`/api/v1/supplier-invoices/${invoice.id}/rows/${row.id}`, { method: "DELETE" });
      router.refresh();
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte ta bort raden"));
    } finally {
      setPending(false);
    }
  }

  // Betalningsläge: where the invoice stands on its way to Betald, and what
  // to do next — the payment file it is in links to the file.
  const liveBatch = invoice.livePaymentBatch;
  const nextStep = supplierInvoiceNextStep(invoice.paymentStage, liveBatch?.batchNumber ?? null);

  return (
    <div>
      <div style={{ marginBottom: 12 }}>
        <StatusStepper {...supplierInvoiceSteps(invoice.paymentStage, liveBatch?.batchNumber ?? null)} />
      </div>
      {nextStep && (
        <FormHint style={{ marginBottom: 16 }}>
          {nextStep}
          {liveBatch && (
            <>
              {" "}
              <GatedLink href={`/inkop/betalfiler/${liveBatch.id}`}>Öppna betalfil {liveBatch.batchNumber}</GatedLink>
            </>
          )}
        </FormHint>
      )}
      <div style={{ display: "flex", gap: 24, marginBottom: 20, alignItems: "center", flexWrap: "wrap" }}>
        <span>Leverantörens fakturanr: <strong>{invoice.invoiceNumber}</strong></span>
        <span>Fakturadatum: {invoice.invoiceDate}</span>
        {invoice.dueDate && <span>Förfaller: {invoice.dueDate}</span>}
        {invoice.purchaseOrderNumber && <span>Inköpsorder: {invoice.purchaseOrderNumber}</span>}
        {/* openAmount is meaningless for draft/cancelled (see
            SupplierInvoiceDetail's own comment) — approved/paid only, same
            gate as the AR mirror InvoiceCard's own Öppet belopp. */}
        {(invoice.status === "approved" || invoice.status === "paid") && (
          <span>
            Öppet belopp: {formatMoney(invoice.openAmount)} {invoice.currency}
            {foreign && invoice.openAmountSek !== null && <> ({formatMoney(invoice.openAmountSek)} kr bokfört)</>}
          </span>
        )}
        {foreign && !invoice.exchangeRateMissing && (
          <span>
            Kurs: {formatRate(invoice.exchangeRate)}
            {rateSourceLabel && <> · {rateSourceLabel}</>}
          </span>
        )}
        {invoice.verificationId && (
          <span>
            Verifikat{" "}
            <VerificationRef id={invoice.verificationId} displayNumber={invoice.verificationDisplayNumber} canOpen={canOpenVerifications} />
          </span>
        )}
      </div>

      {/* Valuta: a foreign draft saved before rates existed and never given one
          cannot be approved until the rate is confirmed — the form fetches the
          one for the invoice date (Spara faktura saves it) or takes an own. */}
      {foreign && invoice.exchangeRateMissing && invoice.status !== "cancelled" && (
        <FormNotice style={{ marginBottom: 20 }}>
          {editable
            ? `Fakturan är i ${invoice.currency} men kursen är inte bekräftad (ett äldre utkast utan kurs), och fakturan kan inte godkännas före dess. Kursen för fakturadatumet visas i Kurs nedan — Spara faktura bekräftar den, eller skriv in en egen kurs.`
            : `Fakturan är i ${invoice.currency} men saknar kurs.`}
        </FormNotice>
      )}

      {/* The supplier charges VAT in the header but the code takes none —
          approving would be refused (supplier-invoice-vat-code). */}
      {editable && chargesNoVat(invoice) && Number(invoice.vatAmount) !== 0 && (
        <FormNotice style={{ marginBottom: 20 }}>
          Fakturan har momsbelopp, men momskoden {invoice.vatCode.name} tar ingen debiterad moms (omvänd moms,
          momsfritt eller import). Välj en svensk momskod eller ange momsbelopp 0.
        </FormNotice>
      )}

      {/* The API's own remarks (supplierInvoiceWarnings) — never a refusal. */}
      {invoice.status !== "cancelled" && invoice.warnings.length > 0 && (
        <FormNotice style={{ marginBottom: 20 }}>
          {invoice.warnings.length === 1 ? (
            invoice.warnings[0]
          ) : (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {invoice.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          )}
        </FormNotice>
      )}

      {/* Header — editable in draft, read-only otherwise. */}
      {editable ? (
        // Remounted when the saved rate changes (the API looked it up again for
        // a new date or currency), so the Kurs field and its source line show
        // what was stored.
        <HeaderForm
          key={`${invoice.supplierId}|${invoice.exchangeRate}|${invoice.exchangeRateSource}|${invoice.exchangeRateDate}`}
          invoice={invoice}
          vatCodes={vatCodes}
          onSaved={() => router.refresh()}
          onDirtyChange={setHeaderDirty}
          saveRef={headerSave}
        />
      ) : (
        <Card maxWidth={520} style={{ marginBottom: 20 }}>
          <FormStack>
            <FormRow>
              <div><strong>Nettobelopp</strong><br />{formatMoney(invoice.netAmount)} {invoice.currency}</div>
              <div><strong>Momsbelopp</strong><br />{formatMoney(invoice.vatAmount)} {invoice.currency}</div>
            </FormRow>
            <div><strong>Bruttobelopp</strong><br />{formatMoney(invoice.grossAmount)} {invoice.currency}</div>
            {foreign && !invoice.exchangeRateMissing && (
              <>
                <FormRow>
                  <div><strong>Nettobelopp i SEK</strong><br />{formatMoney(invoice.sekAmounts.netAmount)} kr</div>
                  <div><strong>Momsbelopp i SEK</strong><br />{formatMoney(invoice.sekAmounts.vatAmount)} kr</div>
                </FormRow>
                <div>
                  <strong>Bruttobelopp i SEK</strong>
                  <br />
                  {formatMoney(invoice.grossAmountSek ?? invoice.sekAmounts.grossAmount)} kr
                </div>
                <FormHint>
                  Fakturan bokfördes i SEK med kursen {formatRate(invoice.exchangeRate)} — leverantörsskulden är
                  bruttobeloppet i SEK.
                </FormHint>
              </>
            )}
            <div><strong>Momskod</strong><br />{invoice.vatCode.name}</div>
            {invoice.note && <div><strong>Notering</strong><br />{invoice.note}</div>}
          </FormStack>
        </Card>
      )}

      <ReverseVatCard invoice={invoice} vatCodes={vatCodes} />

      {invoice.status !== "cancelled" && <PaymentReferenceSection key={`${invoice.paymentReferenceKind}-${invoice.paymentReference}-${invoice.status}-${invoice.paymentBatches.map((b) => `${b.endToEndId}:${b.itemStatus}`).join(",")}`} invoice={invoice} />}
      <UnderlagSection
        filesUrl={`/api/v1/supplier-invoices/${invoice.id}/files`}
        files={invoice.files}
        removable={invoice.status === "draft"}
        lockedBy="attest"
        description="Leverantörens faktura som"
        initialError={uploadFailed ? "Fakturan skapades, men underlaget kunde inte laddas upp — försök igen här." : null}
      />
      {invoice.einvoiceScanId && (
        <p style={{ margin: "8px 0 0" }}>
          <a href={`${API_URL}/api/v1/invoice-scans/${invoice.einvoiceScanId}/einvoice-original`} target="_blank" rel="noreferrer">
            E-faktura (original, XML)
          </a>{" "}
          — mottagen via Peppol och sparad som räkenskapsinformation.
        </p>
      )}

      <SectionHeading spaced>Rader</SectionHeading>
      {invoice.rows.length > 0 ? (
        <Table<SupplierInvoiceRow>
          columns={[
            { key: "description", label: "Beskrivning", width: "minmax(100px, 1.4fr)" },
            { key: "articleNumber", label: "Artikel", width: "minmax(80px, 1fr)" },
            { key: "quantity", label: "Antal", width: "60px", align: "right" },
            { key: "unitPrice", label: foreign ? `À-pris (${invoice.currency})` : "À-pris", width: "84px", align: "right" },
            { key: "lineAmount", label: foreign ? `Belopp (${invoice.currency})` : "Belopp", width: "84px", align: "right" },
            { key: "vatCode", label: "Momskod", width: "minmax(100px, 1fr)" },
            ...(showObjects ? [{ key: "objects", label: "Kostnadsställe / projekt", width: "minmax(140px, 1.2fr)" }] : []),
            { key: "poOrderNumber", label: "IO-matchning", width: "minmax(70px, 1fr)" },
            { key: "id", label: "", width: "84px", align: "right" },
          ]}
          rows={invoice.rows}
          renderCell={(row, key) => {
            switch (key) {
              case "articleNumber":
                return row.articleNumber ? `${row.articleNumber} — ${row.articleName}` : "–";
              case "quantity":
                return formatQuantity(row.quantity);
              case "unitPrice":
                return formatUnitPrice(row.unitPrice);
              case "lineAmount":
                return formatMoney(row.lineAmount);
              case "vatCode":
                // null = the row follows the invoice's code.
                return row.vatCode ? row.vatCode.name : <span style={{ opacity: 0.7 }}>Följer fakturan</span>;
              case "objects":
                // null = the row follows the invoice's own.
                return row.costCenter || row.project ? (
                  <>
                    <div>{dimensionText(row.costCenter)}</div>
                    <div>{dimensionText(row.project)}</div>
                  </>
                ) : (
                  <span style={{ opacity: 0.7 }}>Följer fakturan</span>
                );
              case "poOrderNumber":
                return <MatchCell row={row} />;
              case "id":
                if (!editable) return null;
                return (
                  <Button type="button" size="small" variant="danger" disabled={pending} onClick={() => removeRow(row)}>
                    Ta bort
                  </Button>
                );
              default:
                return row[key as keyof SupplierInvoiceRow] as string;
            }
          }}
        />
      ) : (
        <p>Inga rader tillagda än.</p>
      )}

      {invoice.payments.length > 0 && (
        <>
          <SectionHeading spaced>Betalningar</SectionHeading>
          <Table<SupplierInvoicePaymentEntry & { id: string }>
            columns={[
              { key: "paymentDate", label: "Datum", width: "130px" },
              { key: "paymentNumber", label: "Betalning", width: "160px" },
              { key: "appliedAmount", label: "Belopp", width: "130px", align: "right" },
              { key: "writeOffAmount", label: "Avskrivning", width: "140px", align: "right" },
              // Valuta: the SEK each payment cleared of the booked debt.
              ...(foreign ? [{ key: "settledSek", label: "Avräknat i SEK", width: "140px", align: "right" as const }] : []),
              { key: "verificationId", label: "Verifikat", width: "130px" },
            ]}
            // Table requires a plain `id` — the wire shape only has
            // paymentId (see SupplierInvoicePaymentEntry's own comment).
            rows={invoice.payments.map((p) => ({ ...p, id: p.paymentId }))}
            renderCell={(row, key) => {
              switch (key) {
                case "paymentDate":
                  return row.paymentDate;
                case "paymentNumber":
                  return (
                    <Link style={row.cancelledAt !== null ? CANCELLED_TEXT : undefined} href={`/inkop/betalningar/${row.paymentId}`}>
                      {row.paymentNumber}
                      {row.cancelledAt !== null && (
                        <>
                          {" "}
                          <StatusPill status="stopped" label="Makulerad" compact />
                        </>
                      )}
                    </Link>
                  );
                case "appliedAmount":
                  return <span style={row.cancelledAt !== null ? CANCELLED_TEXT : undefined}>{`${formatMoney(row.appliedAmount)} ${row.currency}`}</span>;
                case "writeOffAmount":
                  return Number(row.writeOffAmount) !== 0 ? `${formatMoney(row.writeOffAmount)} ${row.currency}` : "–";
                case "settledSek":
                  return `${formatMoney(Number(row.appliedAmountSek) + Number(row.writeOffAmountSek))} kr`;
                case "verificationId":
                  if (row.verificationId === null) {
                    return <span title="Kvittning (inget verifikat)">– (kvittning)</span>;
                  }
                  return <VerificationRef id={row.verificationId} displayNumber={row.verificationDisplayNumber} canOpen={canOpenVerifications} />;
                default:
                  return null;
              }
            }}
          />
        </>
      )}

      <div style={{ marginTop: 20, display: "flex", gap: 16, flexWrap: "wrap" }}>
        {editable && (
          <AddRowForm
            invoiceId={invoice.id}
            vatCodes={vatCodes}
            headerVatCodeName={invoice.vatCode.name}
            supplierName={invoice.supplierName}
            purchaseOrderNumber={invoice.purchaseOrderNumber ?? null}
            onDone={() => router.refresh()}
            onFilledChange={setAddRowFilled}
          />
        )}

        <Card maxWidth={320}>
          <FormStack>
            <strong>Åtgärder</strong>
            {/* Here, next to the buttons — at the top of the card it sat
                after the header, underlag, rows and payments. */}
            <FormError>{error}</FormError>
            {invoice.status === "draft" && (
              <Button
                type="button"
                variant="primary"
                disabled={pending || approveBlocker !== null}
                title={approveBlocker ?? undefined}
                onClick={() => statusAction("approve")}
              >
                Godkänn
              </Button>
            )}
            {invoice.status === "draft" && headerDirty && <FormHint attached>Ändringarna i fakturahuvudet sparas först.</FormHint>}
            {approveBlocker && <FormHint attached>{approveBlocker}</FormHint>}
            {/* "Betala" no longer exists (B4) — betald is set by registering
                a payment against the open amount instead: here in a dialog
                (Betalningsläge, 2026-12-08), not on the Betalningar page.
                An invoice in a live payment file is reserved for it. */}
            {invoice.paymentStage === "to_pay" && invoice.openAmount !== 0 && (
              <Button type="button" variant="primary" disabled={pending} onClick={() => setPaymentOpen(true)}>
                Registrera betalning…
              </Button>
            )}
            {(invoice.status === "draft" || invoice.status === "approved") && (
              <Button type="button" variant="danger" disabled={pending} onClick={() => statusAction("cancel")}>
                Avbryt
              </Button>
            )}
            {(invoice.status === "paid" || invoice.status === "cancelled") && <span>Inga åtgärder tillgängliga.</span>}
          </FormStack>
        </Card>
      </div>

      <AuditTrailSection entityType="supplier_invoice" entityId={invoice.registrationNumber} />

      {invoice.paymentStage === "to_pay" && (
        <SupplierPaymentDialog
          open={paymentOpen}
          supplier={{ id: invoice.supplierId, name: invoice.supplierName }}
          invoiceIds={[invoice.id]}
          onClose={() => setPaymentOpen(false)}
          onDone={() => {
            setPaymentOpen(false);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

// Matched PO row + computed price/quantity deviation.
function MatchCell({ row }: { row: SupplierInvoiceRow }) {
  if (!row.poOrderNumber) return <>–</>;
  const parts: string[] = [];
  if (row.priceVariance != null && Number(row.priceVariance) !== 0) parts.push(`pris ${signed(row.priceVariance)}`);
  if (row.quantityVariance != null && Number(row.quantityVariance) !== 0) parts.push(`antal ${signed(row.quantityVariance)}`);
  return (
    <span>
      {row.poOrderNumber}
      {parts.length > 0 && <span style={{ color: "var(--status-stopped-text)" }}> · {parts.join(", ")}</span>}
    </span>
  );
}

// The picker only needs id + label; the invoice carries the supplier's name
// but not its number, so the initial value is shown by name alone.
// `currency` comes with the supplier rows the picker searches (not with the
// invoice's own supplier, whose currency is the invoice's).
type SupplierOption = { id: string; name: string; supplierNumber?: string; currency?: string };

function HeaderForm({
  invoice,
  vatCodes,
  onSaved,
  onDirtyChange,
  saveRef,
}: {
  invoice: SupplierInvoiceDetail;
  vatCodes: VatCodeView[];
  onSaved: () => void;
  // The card's Godkänn saves a changed header first (it books the stored
  // draft) and the unsaved-changes guard watches it.
  onDirtyChange?: (dirty: boolean) => void;
  saveRef?: { current: (() => Promise<string | null>) | null };
}) {
  const [supplier, setSupplier] = useState<SupplierOption | null>({ id: invoice.supplierId, name: invoice.supplierName });
  const [invoiceNumber, setInvoiceNumber] = useState(invoice.invoiceNumber);
  const [invoiceDate, setInvoiceDate] = useState(invoice.invoiceDate);
  const [dueDate, setDueDate] = useState(invoice.dueDate ?? "");
  const [netAmount, setNetAmount] = useState(invoice.netAmount);
  const [vatAmount, setVatAmount] = useState(invoice.vatAmount);
  const [grossAmount, setGrossAmount] = useState(invoice.grossAmount);
  const [vatCodeId, setVatCodeId] = useState(invoice.vatCodeId);
  const dims = useDimensions();
  const [costCenterId, setCostCenterId] = useState(invoice.costCenterId ?? invoice.costCenter?.id ?? "");
  const [projectId, setProjectId] = useState(invoice.projectId ?? invoice.project?.id ?? "");
  // What the picked code means for the VAT (omvänd moms, momsfritt, varor
  // utanför EU); null for a code with a rate.
  const pickedCode =
    vatCodes.find((code) => code.id === vatCodeId)?.code ??
    (vatCodeId === invoice.vatCodeId ? invoice.vatCode.code : undefined);
  const pickedNote = pickedCode !== undefined && isVatCode(pickedCode) ? supplierVatCodeNote(pickedCode) : null;
  const [note, setNote] = useState(invoice.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);

  // Valuta: the Kurs shows what a save records. The saved rate stays until the
  // API would look it up again (a changed Fakturadatum, unless the saved rate
  // was typed in); a rate that is missing (an older draft) starts as the
  // lookup for the date. Only a rate typed in here is sent as a rate — never
  // a looked-up or saved one — and "Använd kursen för fakturadatumet" on a
  // saved own rate sends exchangeRate: null (back to the automatic rate).
  const foreign = invoice.currency !== SEK;
  const invoiceRate = useInvoiceRate({
    currency: foreign ? invoice.currency : null,
    date: invoiceDate,
    // A linked purchase order's rate is what a save falls back on.
    fallbackRate: purchaseOrderFallbackRate(
      invoice.purchaseOrderId ? { currency: invoice.purchaseOrderCurrency, exchangeRate: invoice.purchaseOrderExchangeRate } : null,
      foreign ? invoice.currency : null
    ),
    stored: foreign
      ? {
          rate: invoice.exchangeRateMissing ? "" : String(Number(invoice.exchangeRate)),
          source: invoice.exchangeRateSource,
          sourceDate: invoice.exchangeRateDate,
          invoiceDate: invoice.invoiceDate,
        }
      : undefined,
  });
  // Another supplier with another currency: the invoice gets that currency on
  // save and the API looks the rate up for it — a rate typed here is for the
  // old currency, so the field gives way to a note instead of silently
  // dropping what was typed. The same currency keeps the rate (and a rate
  // typed in this very save is sent along).
  const supplierChanged = supplier !== null && supplier.id !== invoice.supplierId;
  const newCurrency = supplierChanged ? (supplier.currency?.trim().toUpperCase() ?? null) : null;
  const currencyChanging = supplierChanged && newCurrency !== invoice.currency;
  const rateNumber = Number(invoiceRate.rate.replace(",", "."));
  const sekPreview =
    foreign && !currencyChanging && Number.isFinite(rateNumber) && rateNumber > 0
      ? documentSekAmounts({ rate: rateNumber, grossAmount: Number(grossAmount) || 0, vatAmount: Number(vatAmount) || 0, rows: [] })
      : null;

  // The plain fields as the API wants them. Spara faktura sends only those
  // that differ from what the form started from (webbgranskningen
  // 2026-11-11): sending all of them wrote back a Projekt a colleague had
  // changed meanwhile — the API had just learned to write the objects only
  // when sent. The supplier, momskod and rate keep their own rules below.
  const plainValues: Record<string, unknown> = {
    invoiceNumber,
    invoiceDate,
    dueDate: dueDate.trim() || null,
    netAmount: Number(netAmount),
    vatAmount: Number(vatAmount),
    grossAmount: Number(grossAmount),
    note: note.trim() || null,
    costCenterId: costCenterId || null,
    projectId: projectId || null,
  };
  const [savedPlain, setSavedPlain] = useState<Record<string, unknown>>(() => plainValues);
  const changedPlain = Object.fromEntries(
    Object.entries(plainValues).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(savedPlain[key]))
  );
  const rateChange = foreign && !currencyChanging ? invoiceRate.patchValue : undefined;
  const dirty =
    Object.keys(changedPlain).length > 0 ||
    (supplier !== null && supplier.id !== invoice.supplierId) ||
    vatCodeId !== invoice.vatCodeId ||
    rateChange !== undefined;
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  // Saves the header; returns the error text, null when saved.
  async function doSave(): Promise<string | null> {
    if (!supplier) return "Välj leverantören som fakturan ska betalas till";
    if (foreign && !currencyChanging && invoiceRate.typedInvalid) {
      return "Ange en kurs större än 0 — eller välj Använd kursen för fakturadatumet";
    }
    setSaved(false);
    try {
      await apiFetch(`/api/v1/supplier-invoices/${invoice.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          ...changedPlain,
          // Only sent when changed, so an ordinary save never logs a change.
          supplierId: supplier.id !== invoice.supplierId ? supplier.id : undefined,
          // Only sent when changed (the stored code may even be inactive now).
          vatCodeId: vatCodeId !== invoice.vatCodeId ? vatCodeId : undefined,
          // number = a rate typed in, null = back to the automatic rate, left
          // out = the API's own rules (it looks the rate up again for a new
          // currency or date, and for a rate that is missing). Not sent when
          // the supplier change gives the invoice another currency.
          exchangeRate: rateChange,
        }),
      });
      setSavedPlain(plainValues);
      setSaved(true);
      onSaved();
      return null;
    } catch (err) {
      return apiErrorMessage(err, "Kunde inte spara fakturan");
    }
  }
  if (saveRef) saveRef.current = doSave;

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      setError(await doSave());
    } finally {
      setPending(false);
    }
  }

  return (
    <Card maxWidth={520} style={{ marginBottom: 20 }}>
      <Form onSubmit={save}>
        <FormError>{error}</FormError>
        <Field label="Leverantör (betalas till)" htmlFor="hdrSupplier">
          <SearchPicker<SupplierOption>
            id="hdrSupplier"
            endpoint="/api/v1/suppliers"
            value={supplier}
            onChange={setSupplier}
            formatLabel={(s) => (s.supplierNumber ? `${s.supplierNumber} — ${s.name}` : s.name)}
            placeholder="Sök leverantörnummer eller namn…"
            emptyText="Inga leverantörer matchar sökningen"
          />
        </Field>
        {supplierChanged && currencyChanging && (
          <FormNotice>
            {newCurrency
              ? `Fakturans valuta byts från ${invoice.currency} till ${newCurrency} när du sparar och kursen hämtas för fakturadatumet — kontrollera beloppen, som då gäller ${newCurrency}.`
              : `Fakturans valuta byts till den nya leverantörens när du sparar och kursen hämtas för fakturadatumet — kontrollera beloppen, som då gäller den valutan.`}
            {foreign && ` Fakturans nuvarande kurs gäller bara ${invoice.currency} och ersätts — en kurs du skrivit in här sparas inte.`}
          </FormNotice>
        )}
        <FormRow>
          <Field label="Leverantörens fakturanummer" htmlFor="hdrInvoiceNumber">
            <Input id="hdrInvoiceNumber" size="md" required maxLength={50} value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} />
          </Field>
          <Field label="Fakturadatum" htmlFor="hdrInvoiceDate">
            <DateInput id="hdrInvoiceDate" size="sm" required value={invoiceDate} onValueChange={setInvoiceDate} />
          </Field>
        </FormRow>
        <FormRow>
          <Field label="Förfallodatum" htmlFor="hdrDueDate">
            <DateInput id="hdrDueDate" size="sm" value={dueDate} onValueChange={setDueDate} />
          </Field>
          <Field label={`Nettobelopp${foreign ? ` (${invoice.currency})` : ""}`} htmlFor="hdrNet">
            <Input id="hdrNet" type="number" step="0.01" size="sm" value={netAmount} onChange={(e) => setNetAmount(e.target.value)} />
          </Field>
        </FormRow>
        {foreign && !currencyChanging && <InvoiceRateField id="hdrRate" currency={invoice.currency} invoiceRate={invoiceRate} />}
        <FormRow>
          <Field label={`Momsbelopp${foreign ? ` (${invoice.currency})` : ""}`} htmlFor="hdrVat">
            <Input id="hdrVat" type="number" step="0.01" size="sm" value={vatAmount} onChange={(e) => setVatAmount(e.target.value)} />
          </Field>
          <Field label={`Bruttobelopp${foreign ? ` (${invoice.currency})` : ""}`} htmlFor="hdrGross">
            <Input id="hdrGross" type="number" step="0.01" size="sm" value={grossAmount} onChange={(e) => setGrossAmount(e.target.value)} />
          </Field>
        </FormRow>
        {sekPreview && <SekAmountsLine amounts={sekPreview} label="I SEK vid godkännande" />}
        <Field label="Momskod" htmlFor="hdrVatCode">
          <Select id="hdrVatCode" value={vatCodeId} onChange={(e) => setVatCodeId(e.target.value)}>
            {vatCodesFor(vatCodes, "purchase", invoice.vatCodeId).map((code) => (
              <option key={code.id} value={code.id}>
                {vatCodeOptionLabel(code)}
              </option>
            ))}
            {/* The list could not be read — keep the invoice's own code. */}
            {!vatCodes.some((code) => code.id === invoice.vatCodeId) && (
              <option value={invoice.vatCodeId}>{invoice.vatCode.name}</option>
            )}
          </Select>
          <FormHint>
            Gäller alla rader utan egen momskod.
            {pickedNote ? ` Med den här momskoden ska Momsbelopp vara 0. ${pickedNote}` : ""}
          </FormHint>
        </Field>
        <DimensionFields
          idPrefix="hdr"
          lists={dims}
          costCenterId={costCenterId}
          projectId={projectId}
          onCostCenterChange={setCostCenterId}
          onProjectChange={setProjectId}
        />
        {(dims.allCostCenters.length > 0 || dims.allProjects.length > 0) && (
          <FormHint>
            Gäller alla rader utan eget kostnadsställe och projekt, och bokförs på kostnadsraden (restraden tar alltid
            fakturans). Förval är leverantörens kostnadsställe, annars varugruppens, och inköpsorderns projekt.
          </FormHint>
        )}
        <Field label="Notering" htmlFor="hdrNote">
          <Input id="hdrNote" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <FormActions>
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? "Sparar…" : "Spara faktura"}
          </Button>
          {dirty && <span style={{ alignSelf: "center" }}>Osparade ändringar</span>}
          {saved && !dirty && <span style={{ alignSelf: "center" }}>Sparat</span>}
        </FormActions>
      </Form>
    </Card>
  );
}

// Adds a line — with an optional link to a purchase-order row for the same
// article (IO-matchning). The candidates are the invoice supplier's orders
// plus the invoice's own purchase order, which may be another supplier's
// when the invoice is paid to someone else. The API validates the match.
function AddRowForm({
  invoiceId,
  vatCodes,
  headerVatCodeName,
  supplierName,
  purchaseOrderNumber,
  onDone,
  onFilledChange,
}: {
  invoiceId: string;
  vatCodes: VatCodeView[];
  headerVatCodeName: string;
  supplierName: string;
  purchaseOrderNumber: string | null;
  onDone: () => void;
  // Tells the card a row is being filled in (Godkänn waits for it).
  onFilledChange?: (filled: boolean) => void;
}) {
  const [description, setDescription] = useState("");
  const [article, setArticle] = useState<Article | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [unitPrice, setUnitPrice] = useState("");
  // "" = the row follows the invoice's Momskod.
  const [vatCodeId, setVatCodeId] = useState("");
  const [poRowId, setPoRowId] = useState("");
  const dims = useDimensions();
  const [costCenterId, setCostCenterId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [matchOptions, setMatchOptions] = useState<PriceHistoryEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const filled = description.trim() !== "" || article !== null || unitPrice.trim() !== "";
  useEffect(() => {
    onFilledChange?.(filled);
  }, [filled, onFilledChange]);
  // A late answer for article A must not offer A's order rows while B is chosen.
  const matchSeq = useRef(0);

  // Picking an article offers its purchase-order rows as match candidates (price-history rows carry the PO row id).
  async function handleArticleChange(next: Article | null) {
    setArticle(next);
    setPoRowId("");
    setMatchOptions([]);
    const seq = ++matchSeq.current;
    if (!next) return;
    try {
      const history = await apiFetch<Paged<PriceHistoryEntry>>(
        `/api/v1/price-history?articleId=${next.id}&limit=100`
      );
      if (seq !== matchSeq.current) return;
      setMatchOptions(
        history.rows.filter((r) => r.supplierName === supplierName || r.orderNumber === purchaseOrderNumber)
      );
    } catch {
      // Non-fatal — matching just won't be offered.
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!description.trim()) {
      setError("Ange en beskrivning");
      return;
    }
    setError(null);
    setPending(true);
    try {
      await apiFetch(`/api/v1/supplier-invoices/${invoiceId}/rows`, {
        method: "POST",
        body: JSON.stringify({
          description: description.trim(),
          articleId: article?.id ?? undefined,
          quantity: Number(quantity),
          unitPrice: unitPrice.trim() ? Number(unitPrice) : 0,
          vatCodeId: vatCodeId || undefined,
          purchaseOrderRowId: poRowId || undefined,
          // Omitted = the server's default (the article group's cost center);
          // null = the row follows the invoice's own; an id = the row's own.
          costCenterId: costCenterId === NO_OBJECT ? null : costCenterId || undefined,
          // Projects have no row default, so omitted and null both follow the invoice.
          projectId: projectId || null,
        }),
      });
      setCostCenterId("");
      setProjectId("");
      setDescription("");
      setArticle(null);
      setQuantity("1");
      setUnitPrice("");
      setVatCodeId("");
      setPoRowId("");
      setMatchOptions([]);
      onDone();
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte lägga till raden"));
    } finally {
      setPending(false);
    }
  }

  return (
    <Card maxWidth={460}>
      <Form onSubmit={submit}>
        <strong>Lägg till rad</strong>
        <FormError>{error}</FormError>

        <Field label="Beskrivning" htmlFor="rowDescription">
          <Input id="rowDescription" required maxLength={255} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>

        <Field label="Artikel (valfritt)" htmlFor="rowArticle">
          <ArticlePicker id="rowArticle" value={article} onChange={handleArticleChange} />
        </Field>

        <FormRow>
          <Field label="Antal" htmlFor="rowQuantity">
            <Input id="rowQuantity" type="number" min="0" step="any" size="sm" required value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </Field>
          <Field label="À-pris" htmlFor="rowUnitPrice">
            <Input id="rowUnitPrice" type="number" step="any" size="sm" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} />
          </Field>
        </FormRow>

        <Field label="Momskod" htmlFor="rowVatCode">
          <Select id="rowVatCode" value={vatCodeId} onChange={(e) => setVatCodeId(e.target.value)}>
            <option value="">Följer fakturan ({headerVatCodeName})</option>
            {vatCodesFor(vatCodes, "purchase").map((code) => (
              <option key={code.id} value={code.id}>
                {vatCodeOptionLabel(code)}
              </option>
            ))}
          </Select>
        </Field>

        {(dims.allCostCenters.length > 0 || dims.allProjects.length > 0) && (
          <>
            <Field label="Kostnadsställe" htmlFor="rowCostCenter">
              <CostCenterSelect
                id="rowCostCenter"
                all={dims.allCostCenters}
                value={costCenterId}
                onChange={setCostCenterId}
                // Without an article there is no group default to take, so the two choices coincide.
                emptyLabel={article ? "Varugruppens förval" : "Följer fakturan"}
                noneLabel={article ? "Följer fakturan" : undefined}
              />
            </Field>
            <Field label="Projekt" htmlFor="rowProject">
              <ProjectSelect id="rowProject" all={dims.allProjects} value={projectId} onChange={setProjectId} emptyLabel="Följer fakturan" />
            </Field>
          </>
        )}

        {article && matchOptions.length > 0 && (
          <Field label="Koppla till inköpsorderrad (valfritt)" htmlFor="rowPoMatch">
            <Select id="rowPoMatch" value={poRowId} onChange={(e) => setPoRowId(e.target.value)}>
              <option value="">— Ingen matchning —</option>
              {matchOptions.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.orderNumber} · {formatQuantity(o.quantity)} à {formatUnitPrice(o.unitPrice)} {o.currency}
                  {o.deliveryDate ? ` · leverans ${o.deliveryDate}` : ""}
                </option>
              ))}
            </Select>
          </Field>
        )}

        <FormActions>
          <Button type="submit" variant="secondary" disabled={pending}>
            {pending ? "Lägger till…" : "Lägg till rad"}
          </Button>
        </FormActions>
      </Form>
    </Card>
  );
}

// True when the invoice's Momskod takes no VAT charged by the supplier —
// omvänd moms, momsfritt, goods from outside the EU, importmoms.
function chargesNoVat(invoice: SupplierInvoiceDetail): boolean {
  return isVatCode(invoice.vatCode.code) && vatCodeChargesNoVat(invoice.vatCode.code);
}

// Beräknad moms (omvänd): what approving books as both utgående and ingående
// moms per omvänd momskod — the invoice's own preview (reverseVatPreview, the
// function the poster books with), never calculated here.
function ReverseVatCard({ invoice, vatCodes }: { invoice: SupplierInvoiceDetail; vatCodes: VatCodeView[] }) {
  if (invoice.reverseVat.length === 0) return null;
  const total = invoice.reverseVat.reduce((sum, line) => sum + line.vat, 0);
  // Valuta: the base and the VAT are in SEK — the invoice's net at its rate,
  // exactly as the poster books them.
  const nameOf = (code: string) =>
    vatCodes.find((candidate) => candidate.code === code)?.name ?? (isVatCode(code) ? vatCodeEntry(code).label : code);
  return (
    <div style={{ marginBottom: 20 }}>
      <SectionHeading spaced>Beräknad moms (omvänd)</SectionHeading>
      <Table<SupplierInvoiceDetail["reverseVat"][number] & { id: string }>
        columns={[
          { key: "code", label: "Momskod", width: "minmax(220px, 1.6fr)" },
          { key: "base", label: "Underlag", width: "140px", align: "right" },
          { key: "vat", label: "Moms", width: "140px", align: "right" },
        ]}
        rows={invoice.reverseVat.map((line) => ({ ...line, id: line.code }))}
        footer={{
          code: <strong>Summa</strong>,
          vat: <strong>{formatMoney(total)} {SEK}</strong>,
        }}
        renderCell={(line, key) => {
          switch (key) {
            case "code":
              return `${line.code} · ${nameOf(line.code)}`;
            case "base":
              return `${formatMoney(line.base)} ${SEK}`;
            case "vat":
              return `${formatMoney(line.vat)} ${SEK}`;
            default:
              return null;
          }
        }}
      />
      <FormHint>
        Leverantören har inte debiterat någon moms. Nav beräknar den och bokför den som både utgående och ingående moms
        när fakturan godkänns — bruttobeloppet är det som ska betalas.
        {invoice.currency !== SEK &&
          ` Underlaget och momsen är i SEK: fakturans netto i ${invoice.currency} omräknat med kursen ${formatRate(invoice.exchangeRate)}.`}
      </FormHint>
    </div>
  );
}

function signed(value: string): string {
  const n = Number(value);
  return `${n > 0 ? "+" : ""}${formatMoney(value)}`;
}
