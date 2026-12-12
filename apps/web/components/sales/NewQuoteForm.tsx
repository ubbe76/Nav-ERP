"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button } from "../ui/Button";
import { DateInput } from "../ui/DateInput";
import { Checkbox, Field, Input } from "../ui/Field";
import { ArticlePicker } from "../ui/ArticlePicker";
import { ConfigureModal } from "../configurator/ConfigureModal";
import { ConfigurationLineList } from "../configurator/ConfigurationLines";
import type { ConfiguratorEvaluation, ResolveVariantResult, RowConfigurationDraft } from "../../lib/configurator";
import { alreadyOnDocumentText } from "../../lib/orderRowDuplicates";
import { SearchPicker } from "../ui/SearchPicker";
import { UnitSelect, convertPriceInput, convertQuantityInput, useUnitOptions, type UnitOption } from "../ui/UnitSelect";
import { apiFetch } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import { currencyLabel, SEK } from "../../lib/currency";
import {
  calculatedPriceText,
  calculatedUnavailableText,
  omitUnitPriceOnCreate,
  parseRate,
  priceQuotePath,
} from "../../lib/priceQuote";
import { formatStockholmDate } from "../../lib/date";
import { useOrderRate } from "../../lib/useOrderRate";
import { CurrencyInput } from "../ui/CurrencyInput";
import { OrderRateField } from "./OrderRateField";
import { addDaysIso, stockholmToday } from "../../lib/date";
import { useCustomerDeliveryDateSuggestion } from "../../lib/useDeliveryDateSuggestion";
import { DeliveryDateHint } from "../ui/DeliveryDateHint";
import { DeliveryTimeCheckDialog } from "./DeliveryTimeCheckDialog";
import { DeliveryTimeBox } from "./DeliveryTimeBox";
import { useDimensions } from "../../lib/dimensions";
import { DimensionFields } from "../economy/DimensionSelect";
import type { DeliveryTimeCheckRequest } from "../../lib/deliveryTimeCheck";
import { toBaseQuantity, toBasePrice, toUnitPrice } from "../../lib/units";
import { marginLabel, useArticleSelfCost, useConfiguredSelfCost } from "./useArticleMargin";
import type { Article, Customer, CustomerDeliveryAddress, PriceQuote, SalesOrder } from "../../lib/types";
import {
  DeliveryAddressChoice,
  deliveryAddressPayload,
  emptyDeliveryAddressDraft,
  type DeliveryAddressDraft,
} from "./DeliveryAddressChoice";
import { Form, FormActions, FormError, FormHint, FormLineRow, FormLineRowTop, FormNotice, FormRow } from "../ui/Form";
import { configuredEvaluationKey } from "../../lib/configuredEvaluationKey";
import { deliveryTouchedAfter, followedDeliveryDate, rowFollowedDeliveryDate } from "../../lib/requestedDeliveryDate";

interface CreateQuoteResponse {
  order: SalesOrder;
}

interface QuoteRow {
  article: Article | null;
  quantity: string;
  unitPrice: string;
  // C3: row discount in percent, prefilled from the price chain alongside
  // unitPrice.
  discountPercent: string;
  unitId: string; // "" = the article's base unit
  // C3: set once the operator has typed in the price or discount field
  // themselves — the price-chain prefill never overwrites a touched field
  // ("manuellt vinner"). Reset when the article changes.
  priceTouched: boolean;
  // The latest price-quote answer that filled the fields: its source (Kalkylpris)
  // decides whether unitPrice is left out of the create call, and it carries
  // the text and the warning shown under the price.
  quote?: PriceQuote | null;
  // A price suggestion for the row's article/quantity is being fetched: Lägg
  // till rad and the submit button wait for it so a half-priced row is never
  // saved.
  pricing?: boolean;
  // Set when the article came from Konfigurera (Varianten … skapades / fanns redan).
  variantInfo: { articleNumber: string; created: boolean } | null;
  // Beställningsvara (to_order): the template stays the row's article, the choices travel with the row.
  configuration: RowConfigurationDraft | null;
  // Base units per entered unit, reported up by the row's unit dropdown so the
  // parent can express the quantity in the base unit (Leveranstidskontroll).
  unitFactor: number;
  // Own leveransdatum ("" = follows the order); only sent while "Eget leveransdatum per rad" is on.
  deliveryDate: string;
  // Own Önskat leveransdatum ("" = the order's); the row's Leveransdatum
  // follows it until typed (deliveryDateTouched). Same switch as deliveryDate.
  requestedDate: string;
  deliveryDateTouched: boolean;
}

const NO_ROW_DATES = { deliveryDate: "", requestedDate: "", deliveryDateTouched: false };

// Skapa ersättningsorder (Kvalitet): the avvikelse the order is created for.
// The row starts as the claimed article and quantity at à-pris 0, the note
// names the case, and deviationId links the order to it in the create call.
export interface NewOrderDeviation {
  id: string;
  number: string;
  article: Article | null;
  quantity: number | null;
}

// Pass `lockedCustomer` (e.g. from the customer card) to skip the customer
// picker and create the quote for that customer directly. mode "order"
// creates a confirmed kundorder instead of a quote (confirm: true).
export function NewQuoteForm({
  lockedCustomer,
  mode = "quote",
  deviation,
}: {
  lockedCustomer?: Customer;
  mode?: "quote" | "order";
  deviation?: NewOrderDeviation;
}) {
  const router = useRouter();
  const [customer, setCustomer] = useState<Customer | null>(lockedCustomer ?? null);
  // Valuta: the order's currency starts as the customer's (another can be
  // chosen) and, for a foreign one, the Kurs follows today's rate until typed
  // in. SEK always has rate 1.
  const [currency, setCurrency] = useState(lockedCustomer?.currency ?? "SEK");
  const customerKey = customer?.id ?? null;
  useEffect(() => {
    if (customer) setCurrency(customer.currency);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerKey]);
  const orderCurrency = currency.trim().toUpperCase();
  const foreign = /^[A-Z]{3}$/.test(orderCurrency) && orderCurrency !== SEK;
  const orderRate = useOrderRate({ currency: orderCurrency });
  // The rate the rows are priced at: 1 for SEK, the Kurs field's number for a
  // foreign currency (null while it is empty — pricing then waits).
  const exchangeRate = !foreign ? 1 : parseRate(orderRate.rate);
  const pricingKnown = /^[A-Z]{3}$/.test(orderCurrency) && exchangeRate !== null;
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState("");
  // Önskat leveransdatum (etapp 3): the customer's wish. Leveransdatum
  // follows it until the operator types one or takes the check's date.
  const [requestedDeliveryDate, setRequestedDeliveryDate] = useState("");
  // Fasta leveransdagar: without a wish the customer's earliest delivery date
  // prefills Leveransdatum unless the operator has touched it ("manuellt
  // vinner"); an untouched field follows, also back to empty.
  const [dateTouched, setDateTouched] = useState(false);
  // Giltig t.o.m. (offer only): prefilled with today + the system setting.
  // null = not known (settings unavailable) — the field is then omitted and
  // the server applies the same default; "" = cleared on purpose (no date).
  const [quoteValidUntil, setQuoteValidUntil] = useState<string | null>(null);
  useEffect(() => {
    if (mode === "order") return;
    let cancelled = false;
    apiFetch<{ quoteValidityDays?: number }>("/api/v1/settings")
      .then((settings) => {
        const days = settings.quoteValidityDays;
        if (cancelled || typeof days !== "number") return;
        setQuoteValidUntil((current) =>
          current !== null
            ? current
            : days > 0
              ? addDaysIso(stockholmToday(), days)
              : ""
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [mode]);
  const { suggestion, summary, warning } = useCustomerDeliveryDateSuggestion({
    customerId: customer?.id ?? null,
    date: expectedDeliveryDate,
  });
  useEffect(() => {
    if (dateTouched) return;
    setExpectedDeliveryDate(followedDeliveryDate(requestedDeliveryDate, suggestion?.date));
  }, [suggestion, dateTouched, requestedDeliveryDate]);
  const [note, setNote] = useState(deviation ? `Ersättning för ${deviation.number}` : "");
  // A quote answers the customer's inquiry (Kundens förfrågan); a direct
  // order carries their PO number (Kundens ordernummer).
  const [customerOrderNumber, setCustomerOrderNumber] = useState("");
  const [customerInquiryNumber, setCustomerInquiryNumber] = useState("");
  const [customerReference, setCustomerReference] = useState("");
  const dims = useDimensions();
  const [costCenterId, setCostCenterId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [deliveryAddressId, setDeliveryAddressId] = useState("");
  const [deliveryAddresses, setDeliveryAddresses] = useState<CustomerDeliveryAddress[]>([]);
  const [newDeliveryAddress, setNewDeliveryAddress] = useState<DeliveryAddressDraft>(emptyDeliveryAddressDraft());
  const [rows, setRows] = useState<QuoteRow[]>([
    deviation?.article
      ? // Ersättningsorder: the claimed article in its base unit at à-pris 0
        // (priceTouched, so the price chain does not fill a price in).
        {
          article: deviation.article,
          quantity: String(deviation.quantity ?? 1),
          unitPrice: "0",
          discountPercent: "0",
          unitId: "",
          priceTouched: true,
          variantInfo: null,
          configuration: null,
          unitFactor: 1,
          ...NO_ROW_DATES,
        }
      : { article: null, quantity: "1", unitPrice: "0", discountPercent: "0", unitId: "", priceTouched: false, variantInfo: null, configuration: null, unitFactor: 1, ...NO_ROW_DATES },
  ]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // The delivery-address choices belong to the selected customer; the
  // default address is preselected whenever the customer changes.
  useEffect(() => {
    if (!customer) {
      setDeliveryAddresses([]);
      setDeliveryAddressId("");
      return;
    }
    const customerId = customer.id;
    let cancelled = false;
    apiFetch<CustomerDeliveryAddress[]>(`/api/v1/customers/${customerId}/delivery-addresses`)
      .then((addresses) => {
        if (cancelled) return;
        setDeliveryAddresses(addresses);
        setDeliveryAddressId(addresses.find((a) => a.isDefault)?.id ?? "");
      })
      .catch(() => {
        if (!cancelled) setDeliveryAddresses([]);
      });
    return () => {
      cancelled = true;
    };
  }, [customer]);

  const [dtcOpen, setDtcOpen] = useState(false);
  const [perRowDates, setPerRowDates] = useState(false);
  // Rows the check can use: an article and a positive quantity (in base units).
  const checkRows = rows.flatMap((r) => {
    const quantity = Number(r.quantity);
    if (!r.article || !Number.isFinite(quantity) || quantity <= 0) return [];
    return [
      {
        articleId: r.article.id,
        quantity: toBaseQuantity(quantity, r.unitFactor),
        ...(r.configuration ? { configuration: { selection: r.configuration.selection } } : {}),
        ...(perRowDates && r.deliveryDate ? { promisedDate: r.deliveryDate } : {}),
        ...(perRowDates && r.requestedDate ? { requestedDate: r.requestedDate } : {}),
      },
    ];
  });
  // Håller / Håller inte: only a date someone set — typed, taken from the
  // check, or following the customer's wish. The delivery-day suggestion fills
  // the field by itself and is no promise to answer against.
  const promisedSet = (dateTouched || requestedDeliveryDate !== "") && expectedDeliveryDate !== "";
  const checkRequest: DeliveryTimeCheckRequest = {
    ...(customer ? { customerId: customer.id } : {}),
    ...(promisedSet ? { promisedDate: expectedDeliveryDate } : {}),
    ...(requestedDeliveryDate ? { requestedDate: requestedDeliveryDate } : {}),
    rows: checkRows,
  };

  const nounSingular = mode === "order" ? "kundorder" : "offert";

  function updateRow(index: number, patch: Partial<QuoteRow>) {
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  // A new customer prices every untouched row again: the old customer's
  // price and discount must not stay behind as if typed in by hand when the
  // new customer's chain has no match.
  function handleCustomerChange(next: Customer | null) {
    setCustomer(next);
    setRows((prev) =>
      prev.map((r) => (r.priceTouched || r.configuration ? r : { ...r, unitPrice: "0", discountPercent: "0", quote: null })),
    );
  }

  const pricingInFlight = rows.some((r) => r.pricing);

  function addRow() {
    setRows((prev) => [
      ...prev,
      { article: null, quantity: "1", unitPrice: "0", discountPercent: "0", unitId: "", priceTouched: false, variantInfo: null, configuration: null, unitFactor: 1, ...NO_ROW_DATES },
    ]);
  }

  function removeRow(index: number) {
    setRows((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!customer) {
      setError("Välj kund");
      return;
    }
    if (pricingInFlight) return;
    if (rows.some((r) => r.article === null)) {
      setError("Välj artikel på alla rader");
      return;
    }
    if (!/^[A-Z]{3}$/.test(orderCurrency)) {
      setError("Ange valutan som tre bokstäver, t.ex. SEK eller EUR");
      return;
    }
    if (foreign && exchangeRate === null) {
      setError(`Ange kursen för ${orderCurrency} — ingen kurs hittades för dagen`);
      return;
    }
    setError(null);
    setPending(true);
    try {
      const result = await apiFetch<CreateQuoteResponse>("/api/v1/quotes", {
        method: "POST",
        body: JSON.stringify({
          customerId: customer.id,
          // Valuta: always sent — omitted, the API takes the customer's
          // currency, which a SEK order for a EUR customer must not get.
          currency: orderCurrency,
          ...(foreign ? { exchangeRate } : {}),
          expectedDeliveryDate: expectedDeliveryDate || undefined,
          requestedDeliveryDate: requestedDeliveryDate || undefined,
          note: note || undefined,
          ...(mode === "order"
            ? { customerOrderNumber: customerOrderNumber.trim() || undefined }
            : { customerInquiryNumber: customerInquiryNumber.trim() || undefined }),
          customerReference: customerReference.trim() || undefined,
          costCenterId: costCenterId || undefined,
          projectId: projectId || undefined,
          ...deliveryAddressPayload(deliveryAddressId, newDeliveryAddress, undefined),
          confirm: mode === "order",
          ...(deviation ? { deviationId: deviation.id } : {}),
          ...(mode === "order" || quoteValidUntil === null ? {} : { quoteValidUntil: quoteValidUntil === "" ? null : quoteValidUntil }),
          rows: rows.map((r) => ({
            articleId: r.article!.id,
            quantity: Number(r.quantity),
            // Sent explicitly — except an untouched chain suggestion, which
            // the server prices itself so the row gets the chain's origin
            // (and follows the order's markups later).
            ...(omitUnitPriceOnCreate(r.priceTouched, r.quote)
              ? {}
              : { unitPrice: Number(r.unitPrice), discountPercent: Number(r.discountPercent) }),
            unitId: r.unitId === "" ? null : r.unitId,
            configuration: r.configuration ? { selection: r.configuration.selection } : undefined,
            expectedDeliveryDate: perRowDates && r.deliveryDate ? r.deliveryDate : undefined,
            requestedDeliveryDate: perRowDates && r.requestedDate ? r.requestedDate : undefined,
          })),
        }),
      });
      router.push(`${mode === "order" ? "/forsaljning/ordrar" : "/forsaljning/offerter"}/${result.order.id}`);
    } catch (err) {
      setError(apiErrorMessage(err, `Kunde inte skapa ${nounSingular}en`));
      setPending(false);
    }
  }

  return (
    <Form onSubmit={handleSubmit}>
      <FormError>{error}</FormError>

      {lockedCustomer ? (
        <Field label="Kund" htmlFor="customerId">
          <Input id="customerId" value={lockedCustomer.name} disabled />
        </Field>
      ) : (
        <Field label="Kund" htmlFor="customerId">
          <SearchPicker
            id="customerId"
            endpoint="/api/v1/customers"
            value={customer}
            onChange={handleCustomerChange}
            formatLabel={(c) => `${c.customerNumber} — ${c.name}`}
            placeholder="Sök kundnummer eller namn…"
            emptyText="Inga kunder matchar sökningen"
          />
        </Field>
      )}

      <FormRow>
        <Field label="Valuta" htmlFor="quoteCurrency">
          <CurrencyInput id="quoteCurrency" required value={currency} onValueChange={setCurrency} />
          {customer && customer.currency !== orderCurrency && (
            <FormHint>Kundens valuta är {customer.currency}.</FormHint>
          )}
        </Field>
        {foreign && <OrderRateField id="quoteExchangeRate" currency={orderCurrency} orderRate={orderRate} quote={mode !== "order"} />}
      </FormRow>
      {foreign && rows.some((r) => r.priceTouched) && (
        <FormHint attached>Priser som är inskrivna för hand räknas inte om när valuta eller kurs ändras.</FormHint>
      )}

      <FormRow>
        <Field label="Önskat leveransdatum (valfritt)" htmlFor="requestedDeliveryDate">
          <DateInput id="requestedDeliveryDate" size="sm" value={requestedDeliveryDate} onValueChange={setRequestedDeliveryDate} />
        </Field>
        <Field label="Leveransdatum (valfritt)" htmlFor="expectedDeliveryDate">
          <DateInput
            id="expectedDeliveryDate"
            size="sm"
            value={expectedDeliveryDate}
            onValueChange={(value) => {
              // Emptied while there is a wish: it follows the wish again.
              const touched = deliveryTouchedAfter(value, requestedDeliveryDate);
              setDateTouched(touched);
              setExpectedDeliveryDate(touched ? value : followedDeliveryDate(requestedDeliveryDate, suggestion?.date));
            }}
          />
          {!dateTouched && requestedDeliveryDate !== "" && <FormHint>Följer önskat leveransdatum tills du ändrar det.</FormHint>}
          <DeliveryDateHint summary={summary} warning={warning} />
          <div style={{ marginTop: 8 }}>
            <Button type="button" variant="secondary" size="small" disabled={checkRows.length === 0} onClick={() => setDtcOpen(true)}>
              Leveranstidskontroll
            </Button>
          </div>
        </Field>
      </FormRow>
      <FormRow>
        <Field label="Anteckning (valfritt)" htmlFor="note">
          <Input id="note" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </FormRow>

      {mode !== "order" && (
        <FormRow>
          <Field label="Giltig t.o.m. (valfritt)" htmlFor="quoteValidUntil">
            <DateInput
              id="quoteValidUntil"
              size="sm"
              value={quoteValidUntil ?? ""}
              onValueChange={setQuoteValidUntil}
            />
          </Field>
        </FormRow>
      )}

      <FormRow>
        {mode === "order" ? (
          <Field label="Kundens ordernummer (valfritt)" htmlFor="customerOrderNumber">
            <Input
              id="customerOrderNumber"
              size="md"
              maxLength={50}
              value={customerOrderNumber}
              onChange={(e) => setCustomerOrderNumber(e.target.value)}
            />
          </Field>
        ) : (
          <Field label="Kundens förfrågan (valfritt)" htmlFor="customerInquiryNumber">
            <Input
              id="customerInquiryNumber"
              size="md"
              maxLength={50}
              value={customerInquiryNumber}
              onChange={(e) => setCustomerInquiryNumber(e.target.value)}
            />
          </Field>
        )}
        <Field label="Referens (valfritt)" htmlFor="customerReference">
          <Input
            id="customerReference"
            maxLength={100}
            value={customerReference}
            onChange={(e) => setCustomerReference(e.target.value)}
          />
        </Field>
      </FormRow>

      <DimensionFields
        idPrefix="quote"
        lists={dims}
        costCenterId={costCenterId}
        projectId={projectId}
        onCostCenterChange={setCostCenterId}
        onProjectChange={setProjectId}
      />

      {customer && (
        <DeliveryAddressChoice
          idPrefix="quote"
          addresses={deliveryAddresses}
          value={deliveryAddressId}
          onChange={setDeliveryAddressId}
          draft={newDeliveryAddress}
          onDraftChange={setNewDeliveryAddress}
        />
      )}

      <div>
        <Label>Rader</Label>
        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 8 }}>
          {rows.map((row, index) => (
            <QuoteRowFields
              key={index}
              index={index}
              row={row}
              customerId={customer?.id ?? null}
              currency={orderCurrency}
              exchangeRate={exchangeRate}
              pricingKnown={pricingKnown}
              otherRows={rows.filter((_, i) => i !== index).map((r) => ({ articleId: r.article?.id ?? "", configuration: r.configuration }))}
              documentWord={mode === "quote" ? "offerten" : "ordern"}
              canRemove={rows.length > 1}
              perRowDate={perRowDates}
              orderRequestedDate={requestedDeliveryDate}
              onChange={(patch) => updateRow(index, patch)}
              onRemove={() => removeRow(index)}
            />
          ))}
        </div>
        <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10 }}>
          <Checkbox checked={perRowDates} onChange={(e) => setPerRowDates(e.target.checked)} />
          <span>Eget leveransdatum per rad</span>
        </label>
        <div style={{ marginTop: 10 }}>
          <Button type="button" variant="secondary" size="small" disabled={pricingInFlight} onClick={addRow}>
            + Lägg till rad
          </Button>
        </div>
      </div>

      <DeliveryTimeBox
        request={checkRows.length > 0 ? checkRequest : null}
        withCustomer={customer !== null}
        rowsWithOwnDate={perRowDates ? rows.filter((r) => r.deliveryDate).length : 0}
        onUseDate={(date) => {
          // Same as the check dialog: a date taken from the estimate counts as
          // typed by hand (the delivery-day suggestion no longer overwrites it).
          setDateTouched(true);
          setExpectedDeliveryDate(date);
        }}
      />

      <FormActions>
        <Button type="submit" variant="primary" disabled={pending || pricingInFlight}>
          {pending ? "Skapar…" : mode === "order" ? "Skapa kundorder" : "Skapa offert"}
        </Button>
      </FormActions>

      <DeliveryTimeCheckDialog
        open={dtcOpen}
        onClose={() => setDtcOpen(false)}
        request={checkRequest}
        withCustomer={customer !== null}
        rowsWithOwnDate={perRowDates ? rows.filter((r) => r.deliveryDate).length : 0}
        onUseDate={(date) => {
          // A date taken from the check counts as typed by hand: the customer's
          // delivery-day suggestion no longer overwrites it.
          setDateTouched(true);
          setExpectedDeliveryDate(date);
          setDtcOpen(false);
        }}
      />
    </Form>
  );
}

// One quote/order row: article + quantity/price with a unit dropdown.
// Picking an article pre-selects its sales unit; switching unit re-expresses
// the entered quantity and price in the new unit (500 kg ⇄ 100 st).
//
// C3 price/discount prefill: whenever the article or the (unit-invariant)
// base quantity changes, and the operator hasn't typed in the price/discount
// fields themselves this session (row.priceTouched), a GET /price-quote
// fills unitPrice + discountPercent from the price chain. Race-guarded with
// a per-row request-sequence counter (same pattern as SearchPicker's
// debounced search) so a stale response from an earlier quantity edit can
// never clobber a later one.
function QuoteRowFields({
  index,
  row,
  customerId,
  currency,
  exchangeRate,
  pricingKnown,
  otherRows,
  documentWord,
  canRemove,
  perRowDate,
  orderRequestedDate,
  onChange,
  onRemove,
}: {
  index: number;
  row: QuoteRow;
  // The article ids of the form's other rows, for the "already on" notice.
  otherRows: { articleId: string; configuration: RowConfigurationDraft | null }[];
  documentWord: "offerten" | "ordern";
  customerId: string | null;
  // Valuta: the order's currency and rate (1 for SEK; null = a foreign rate
  // that is not typed in yet, so nothing can be priced). pricingKnown is false
  // while the currency code or the rate is unusable.
  currency: string;
  exchangeRate: number | null;
  pricingKnown: boolean;
  canRemove: boolean;
  perRowDate: boolean;
  // The order's Önskat leveransdatum: a row repeating it follows the order.
  orderRequestedDate: string;
  onChange: (patch: Partial<QuoteRow>) => void;
  onRemove: () => void;
}) {
  const unitOptions = useUnitOptions(row.article);
  const currentFactor = unitOptions.find((o) => o.value === row.unitId)?.factor ?? 1;
  const unitCode = unitOptions.find((o) => o.value === row.unitId)?.code;
  const requestSeq = useRef(0);
  // The configured row's evaluation the ConfigureModal delivered (see handleConfigured).
  const modalEvaluatedKey = useRef<string | null>(null);
  // The touched flag as it is when a prefill response LANDS — the effect's
  // closure holds it as it was when the request left, so a price typed while
  // the request was in flight would otherwise be overwritten ("manuellt vinner").
  const priceTouchedNow = useRef(row.priceTouched);
  priceTouchedNow.current = row.priceTouched;

  // Report the unit factor up so the form can send base-unit quantities to the check.
  useEffect(() => {
    if (row.unitFactor !== currentFactor) onChange({ unitFactor: currentFactor });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentFactor, row.unitFactor]);

  const [configureTemplate, setConfigureTemplate] = useState<Article | null>(null);
  const [configureKey, setConfigureKey] = useState(0);
  const [configureMode, setConfigureMode] = useState<"variants" | "to_order">("variants");

  const alreadyOnDocument = alreadyOnDocumentText(otherRows, row.article?.id, documentWord);

  function handleArticleChange(article: Article | null) {
    if (article?.configuratorMode === "variants" || article?.configuratorMode === "to_order") {
      // variants: Konfigurera hands back the variant article; to_order: the template stays and the choices go on the row.
      onChange({
        article: article.configuratorMode === "to_order" ? article : null,
        unitId: article.salesUnitId ?? "",
        priceTouched: false,
        unitPrice: "0",
        discountPercent: "0",
        quote: null,
        pricing: false,
        variantInfo: null,
        configuration: null,
      });
      setConfigureMode(article.configuratorMode);
      setConfigureTemplate(article);
      setConfigureKey((k) => k + 1);
      return;
    }
    // The previous article's price and discount go: they would otherwise be
    // saved as if typed in by hand on the new article.
    onChange({
      article,
      unitId: article?.salesUnitId ?? "",
      priceTouched: false,
      unitPrice: "0",
      discountPercent: "0",
      quote: null,
      pricing: article !== null,
      variantInfo: null,
      configuration: null,
    });
  }

  function handleConfigured(draft: RowConfigurationDraft) {
    setConfigureTemplate(null);
    // The dialog has just evaluated these choices for this quantity and
    // customer — the effect below needn't ask again.
    modalEvaluatedKey.current = configuredEvaluationKey(draft.selection, customerId, baseQuantity ?? 1, currency, exchangeRate);
    if (!row.priceTouched && draft.evaluation.price.unitPrice !== null) {
      onChange({
        configuration: draft,
        quote: null,
        unitPrice: String(toUnitPrice(draft.evaluation.price.unitPrice, currentFactor)),
        discountPercent: String(draft.evaluation.price.discountPercent),
      });
    } else {
      onChange({ configuration: draft });
    }
  }

  function handleResolved({ article: variant, created }: ResolveVariantResult) {
    setConfigureTemplate(null);
    onChange({
      article: variant,
      unitId: variant.salesUnitId ?? "",
      priceTouched: false, // the price-quote effect now prices the variant through its chain
      unitPrice: "0",
      discountPercent: "0",
      quote: null,
      pricing: true,
      variantInfo: { articleNumber: variant.articleNumber, created },
    });
  }

  function handleUnitChange(option: UnitOption) {
    onChange({
      unitId: option.value,
      quantity: convertQuantityInput(row.quantity, currentFactor, option.factor),
      unitPrice: convertPriceInput(row.unitPrice, currentFactor, option.factor),
    });
  }

  const articleId = row.article?.id ?? null;
  const enteredQuantity = Number(row.quantity);
  const baseQuantity =
    Number.isFinite(enteredQuantity) && enteredQuantity > 0 ? toBaseQuantity(enteredQuantity, currentFactor) : null;

  // A configured row's cost is its own derived structure's, at the row's quantity.
  const templateSelfCost = useArticleSelfCost(row.configuration ? null : articleId);
  const configuredSelfCost = useConfiguredSelfCost(
    row.configuration ? articleId : null,
    (row.configuration?.selection as Record<string, unknown> | undefined) ?? null,
    baseQuantity
  );
  const selfCostPerUnit = row.configuration ? configuredSelfCost : templateSelfCost;

  useEffect(() => {
    if (row.priceTouched || !articleId || !customerId || baseQuantity === null || row.configuration || !pricingKnown) {
      // Nothing to price (or the operator took over): drop a request in flight
      // and release the buttons.
      requestSeq.current++;
      if (row.pricing) onChange({ pricing: false });
      return;
    }
    const seq = ++requestSeq.current;
    if (!row.pricing) onChange({ pricing: true });
    apiFetch<PriceQuote>(priceQuotePath({ customerId, articleId, quantity: baseQuantity, currency, exchangeRate }))
      .then((quote) => {
        if (seq !== requestSeq.current) return; // superseded by a newer article/quantity edit
        if (priceTouchedNow.current) return;
        if (!quote.price) {
          onChange({ quote, pricing: false }); // no chain match — the fields stay as they are, only a warning may show
          return;
        }
        onChange({
          quote,
          pricing: false,
          unitPrice: String(toUnitPrice(quote.price.unitPrice, currentFactor)),
          discountPercent: String(quote.price.discountPercent),
        });
      })
      .catch(() => {
        // Best-effort prefill — silently leave the fields untouched on error.
        if (seq === requestSeq.current) onChange({ pricing: false });
      });
    // currentFactor is a dep too — a unit switch mid-flight must bump seq so
    // a response computed for the OLD factor never lands in a field now
    // displayed in the new unit (toUnitPrice divides by whatever factor is
    // captured in this closure).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [articleId, baseQuantity, customerId, row.priceTouched, currentFactor, row.configuration !== null, currency, exchangeRate, pricingKnown]);

  // A configured row is priced by the configurator: re-evaluate when the quantity or the customer changes
  // (staffel / customer price), unless the price was typed by hand.
  const configuredSelection = row.configuration?.selection ?? null;
  useEffect(() => {
    if (!configuredSelection || !articleId || baseQuantity === null || !pricingKnown) return;
    const key = configuredEvaluationKey(configuredSelection, customerId, baseQuantity, currency, exchangeRate);
    if (modalEvaluatedKey.current === key) {
      modalEvaluatedKey.current = null;
      return;
    }
    modalEvaluatedKey.current = null;
    const seq = ++requestSeq.current;
    onChange({ pricing: true });
    apiFetch<ConfiguratorEvaluation>(`/api/v1/configurator/${articleId}/evaluate`, {
      method: "POST",
      body: JSON.stringify({
        selection: configuredSelection,
        ...(customerId ? { customerId } : {}),
        quantity: baseQuantity,
        // Valuta: the order's currency (SEK too) and, for a foreign one, its rate.
        currency,
        ...(currency !== SEK && exchangeRate ? { exchangeRate } : {}),
      }),
    })
      .then((evaluation) => {
        if (seq !== requestSeq.current) return;
        if (priceTouchedNow.current || evaluation.price.unitPrice === null) {
          onChange({ pricing: false });
          return;
        }
        onChange({
          quote: null,
          pricing: false,
          unitPrice: String(toUnitPrice(evaluation.price.unitPrice, currentFactor)),
          discountPercent: String(evaluation.price.discountPercent),
        });
      })
      .catch(() => {
        // Best-effort, like the price-quote prefill.
        if (seq === requestSeq.current) onChange({ pricing: false });
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configuredSelection, articleId, baseQuantity, customerId, row.priceTouched, currentFactor, currency, exchangeRate, pricingKnown]);

  return (
    <FormLineRow>
      <FormLineRowTop>
        <Field label="Artikel" htmlFor={`articleId-${index}`}>
          <ArticlePicker orderable configurable id={`articleId-${index}`} value={row.article} onChange={handleArticleChange} />
        </Field>
        <Button
          type="button"
          variant="ghost"
          size="small"
          aria-label="Ta bort rad"
          disabled={!canRemove}
          onClick={onRemove}
        >
          ✕
        </Button>
      </FormLineRowTop>
      {alreadyOnDocument && <FormNotice>{alreadyOnDocument}</FormNotice>}
      {row.variantInfo && (
        <FormHint>
          Varianten <strong>{row.variantInfo.articleNumber}</strong> {row.variantInfo.created ? "skapades" : "fanns redan"}
        </FormHint>
      )}
      {row.configuration && (
        <>
          <ConfigurationLineList lines={row.configuration.lines} />
          <Button
            type="button"
            size="small"
            variant="ghost"
            onClick={() => {
              setConfigureKey((k) => k + 1);
              setConfigureTemplate(row.article);
            }}
          >
            Konfigurera om
          </Button>
        </>
      )}
      <ConfigureModal
        open={configureTemplate !== null}
        openKey={configureKey}
        template={configureTemplate}
        customerId={customerId}
        showPrice
        quantity={baseQuantity ?? 1}
        currency={pricingKnown ? currency : undefined}
        exchangeRate={exchangeRate}
        initialSelection={row.configuration?.selection}
        onConfigured={configureMode === "to_order" ? handleConfigured : undefined}
        onResolved={configureMode === "variants" ? handleResolved : undefined}
        onCancel={() => {
          setConfigureTemplate(null);
          if (configureMode === "to_order" && !row.configuration) onChange({ article: null });
        }}
      />
      <FormRow columns={4}>
        <Field label="Antal" htmlFor={`quantity-${index}`}>
          <Input
            id={`quantity-${index}`}
            type="number"
            min="0"
            step="any"
            size="sm"
            required
            value={row.quantity}
            onChange={(e) => onChange({ quantity: e.target.value })}
          />
        </Field>
        <Field label="Enhet" htmlFor={`unit-${index}`}>
          <UnitSelect id={`unit-${index}`} options={unitOptions} value={row.unitId} onChange={handleUnitChange} />
        </Field>
        <Field label={unitCode ? `Á-pris (${currencyLabel(currency)}/${unitCode})` : `Á-pris (${currencyLabel(currency)})`} htmlFor={`unitPrice-${index}`}>
          <Input
            id={`unitPrice-${index}`}
            type="number"
            min="0"
            step="any"
            size="sm"
            required
            value={row.unitPrice}
            onChange={(e) => onChange({ unitPrice: e.target.value, priceTouched: true, pricing: false })}
          />
        </Field>
        <Field label="Rabatt (%)" htmlFor={`discountPercent-${index}`}>
          <Input
            id={`discountPercent-${index}`}
            type="number"
            min="0"
            step="any"
            size="xs"
            value={row.discountPercent}
            onChange={(e) => onChange({ discountPercent: e.target.value, priceTouched: true, pricing: false })}
          />
        </Field>
      </FormRow>
      {perRowDate && (
        <FormRow>
          <Field label="Önskat leveransdatum (tomt = som ordern)" htmlFor={`requestedDate-${index}`}>
            <DateInput
              id={`requestedDate-${index}`}
              size="sm"
              value={row.requestedDate}
              // The row's Leveransdatum follows its wish until typed.
              onValueChange={(value) =>
                onChange({ requestedDate: value, ...(row.deliveryDateTouched ? {} : { deliveryDate: rowFollowedDeliveryDate(value, orderRequestedDate) }) })
              }
            />
          </Field>
          <Field label="Leveransdatum (tomt = som ordern)" htmlFor={`deliveryDate-${index}`}>
            <DateInput
              id={`deliveryDate-${index}`}
              size="sm"
              value={row.deliveryDate}
              onValueChange={(value) => {
                const touched = deliveryTouchedAfter(value, row.requestedDate);
                onChange({ deliveryDate: touched ? value : rowFollowedDeliveryDate(row.requestedDate, orderRequestedDate), deliveryDateTouched: touched });
              }}
            />
          </Field>
        </FormRow>
      )}
      {!row.priceTouched && row.quote && calculatedPriceText(row.quote, formatStockholmDate) && (
        <FormHint>{calculatedPriceText(row.quote, formatStockholmDate)}</FormHint>
      )}
      {!row.priceTouched && calculatedUnavailableText(row.quote) && (
        <FormNotice>{calculatedUnavailableText(row.quote)}</FormNotice>
      )}
      {/* Täckningsbidrag against the article's latest saved pre-calculation,
          recomputed locally as the price is typed. */}
      <FormHint>
        {marginLabel(
          selfCostPerUnit,
          baseQuantity,
          toBasePrice(Number(row.unitPrice), currentFactor),
          Number(row.discountPercent),
          exchangeRate
        ) ?? "TB —"}
      </FormHint>
    </FormLineRow>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <div style={{ fontFamily: "var(--font-body)", fontSize: 13, fontWeight: 600, color: "var(--color-text-primary)" }}>{children}</div>;
}
