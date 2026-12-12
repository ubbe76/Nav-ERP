"use client";

import { confirmDelete, confirmDialog } from "../../lib/confirm";
import {
  deliveryDateFollowsRequested,
  deliveryDateQuestion,
  deliveryTouchedAfter,
  rowFollowedDeliveryDate,
} from "../../lib/requestedDeliveryDate";
import { useUnsavedGuard } from "../../lib/unsavedGuard";
import { openDocument } from "../../lib/tabNavigation";
import { outflowLocationChoices } from "../../lib/stockLocations";
import { QuoteExpiredBadge, isQuoteExpired } from "./QuoteExpiredBadge";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { DeliveryTimeCheckDialog } from "./DeliveryTimeCheckDialog";
import { SupplyDialog, SupplyHint } from "./SupplyDialog";
import { SalesFollowUpDialog, type SalesFollowUpTarget } from "./SalesFollowUpDialog";
import { RowChangeFollowUpDialog, type RowChangeFollowUp } from "./RowChangeFollowUpDialog";
import { ReplanStructureDialog, type ReplanStructureTarget } from "../planning/ReplanStructureDialog";
import { FOLLOW_UP_ORDER_STATUSES, hasMadeForIt, type SalesFollowUp } from "../../lib/salesFollowUp";
import { SUPPLY_ORDER_STATUSES } from "../../lib/supply";
import { DeliveryTimeBox } from "./DeliveryTimeBox";
import { DeliveryOutlookCell, DeliveryOutlookHead, deliveryOutlookDetail, useDeliveryOutlook } from "./DeliveryOutlook";
import { OUTLOOK_ORDER_STATUSES } from "../../lib/deliveryOutlook";
import { FreightQuoteDialog } from "../shipping/FreightQuoteDialog";
import { formatSek } from "../../lib/shipping";
import Link from "next/link";
import { RowDeviationLink } from "../quality/RowDeviationLink";
import { newDeviationHref, type NewDeviationParams } from "../../lib/quality";
import { RowMenu } from "../ui/RowMenu";
import { ArticleOverviewButton } from "../articles/ArticleOverviewButton";
import { ArticleLink } from "../articles/ArticleLink";
import { GatedLink } from "../ui/GatedLink";
import { SearchPicker } from "../ui/SearchPicker";
import { ChangeCustomerDialog, type CustomerChangePreview } from "./ChangeCustomerDialog";
import type { CustomerRef } from "../../lib/types";
import { StatusPill } from "../ui/StatusPill";
import { SectionHeading } from "../ui/SectionHeading";
import { useCan } from "../PermissionsProvider";
import { useRouter } from "next/navigation";
import { Table, shareTrack } from "../ui/Table";
import { Button } from "../ui/Button";
import buttonStyles from "../ui/Button.module.css";
import fieldStyles from "../ui/Field.module.css";
import { Modal } from "../ui/Modal";
import { DateInput } from "../ui/DateInput";
import { Field, Input, Select } from "../ui/Field";
import { ArticlePicker } from "../ui/ArticlePicker";
import { ConfigureModal } from "../configurator/ConfigureModal";
import { ConfigurationLineList, ConfigurationLines } from "../configurator/ConfigurationLines";
import { selectionFromEntries, type ConfiguratorEvaluation, type ConfiguratorSelection, type ResolveVariantResult, type RowConfigurationDraft, type VariantOf } from "../../lib/configurator";
import { UnitSelect, convertPriceInput, convertQuantityInput, convertStoredPriceInput, convertStoredQuantityInput, useUnitOptions, type UnitOption } from "../ui/UnitSelect";
import { DocumentHeaderCard } from "../documents/DocumentHeaderCard";
import { DocumentActionBar } from "../documents/DocumentActionBar";
import { ManualStatusChange } from "../documents/ManualStatusChange";
import { TermsFields, termsFrom, termsLabel, termsPayload, type TermsRegisters, type TermsValue } from "../documents/TermsFields";
import { formatStockholmDate, formatStockholmDateTime } from "../../lib/date";
import { configuredDeliveryWarning } from "../../lib/configuredDelivery";
import { enteredBaseQuantity, enteredRestQuantity, toBaseQuantity, toBasePrice, toUnitPrice, toUnitQuantity } from "../../lib/units";
import { requoteFor } from "../../lib/rowRequote";
import { marginLabel, useArticleSelfCost, useConfiguredSelfCost } from "./useArticleMargin";
import { computeLineMargin, sumMargins } from "../../lib/margin";
import { formatMoney, formatUnitPrice } from "../../lib/format";
import { currencyLabel, formatRate, SEK, toSek } from "../../lib/currency";
import {
  calculatedPriceText,
  calculatedUnavailableText,
  omitUnitPriceOnCreate,
  omitUnitPriceOnEdit,
  parseRate,
  priceQuotePath,
} from "../../lib/priceQuote";
import { useOrderRate } from "../../lib/useOrderRate";
import { CurrencyInput } from "../ui/CurrencyInput";
import { OrderRateField } from "./OrderRateField";
import { apiFetch } from "../../lib/api";
import { BatchSelect, useBatchBalances } from "../stock/BatchSelect";
import { notify } from "../../lib/notice";
import { BATCH_AUTO, batchIdField, expiredBatchLocationId } from "../../lib/batch";
import { compressSerialNumbers } from "../../lib/serials";
import { serialCountOf } from "../../lib/serialInput";
import { DeliverySerialsField, SerialCellPicker, isDeliverySerial, isStockSerial, useSerialModes } from "../stock/SerialNumbers";
import { stashReleaseWarnings } from "../../lib/releaseWarnings";
import { apiErrorMessage } from "../../lib/errorMessages";
import { askBumpRevision } from "../../lib/revision";
import { changedMarkups, parseMarkupField, repricingMessage } from "../../lib/markupRepricing";
import { ApiError } from "../../lib/api";
import { headerDimensionFields, useDimensions } from "../../lib/dimensions";
import { DimensionFields } from "../economy/DimensionSelect";
import { salesDocumentKind } from "../../lib/salesDocumentKind";
import {
  MANUFACTURING_ORDER_STATUS_PILL,
  SALES_ORDER_STATUS_PILL,
  type Article,
  type CustomerDeliveryAddress,
  type ManufacturingOrder,
  type ManufacturingOrderStatus,
  type OrderFreight,
  type PriceQuote,
  type MarkupRepricingPlan,
  type SalesOrder,
  type SalesOrderStatus,
  type SalesOrderRow,
  type StockLocation,
} from "../../lib/types";
import {
  DeliveryAddressChoice,
  NEW_DELIVERY_ADDRESS,
  deliveryAddressPayload,
  emptyDeliveryAddressDraft,
  type DeliveryAddressDraft,
} from "./DeliveryAddressChoice";
import { alreadyOnDocumentText } from "../../lib/orderRowDuplicates";
import { useSalesRowEntry } from "./SalesRowEntry";
import { Form, FormActions, FormError, FormHint, FormNotice, FormRow } from "../ui/Form";
import { SuggestedDueDateField } from "../manufacturing/SuggestedDueDateField";
import { configuredEvaluationKey } from "../../lib/configuredEvaluationKey";
import { usePlaceLabels } from "../stock/WarehouseMode";
import { DocumentIdentity } from "../documents/DocumentIdentity";
import { StatusStepper } from "../documents/StatusStepper";
import { CardTabs, type CardTab } from "../documents/CardTabs";
import { HeaderCell, HeaderEditor, HeaderValue } from "../documents/HeaderEditor";
import { DocumentTotals } from "../documents/DocumentTotals";

// Order is reached only through Skapa kundorder (the API refuses set-status
// to it), so the manual status change never offers it.
const MANUAL_SALES_ORDER_STATUSES = Object.fromEntries(
  Object.entries(SALES_ORDER_STATUS_PILL).filter(([status]) => status !== "ordered")
);

interface SalesOrderDetailProps {
  order: SalesOrder;
  rows: SalesOrderRow[];
  locations: StockLocation[];
  deliveryAddresses: CustomerDeliveryAddress[];
  registers: TermsRegisters;
  freightEnabled: boolean;
  // Programramen steg 3: the card's head and its other tabs, from the page.
  pageTitle: string;
  number: string;
  note?: ReactNode;
  help?: ReactNode;
  tabs?: CardTab[];
}

// The status steps (Programramen steg 3): an order's flow, a quote's; Förlorad
// and Avbruten stand outside it.
const ORDER_STEPS: SalesOrderStatus[] = ["confirmed", "in_production", "delivered", "invoiced"];
const QUOTE_STEPS: SalesOrderStatus[] = ["quote", "ordered"];

function salesSteps(order: SalesOrder) {
  const pill = SALES_ORDER_STATUS_PILL[order.status];
  const quote = salesDocumentKind(order) === "quote";
  const keys = quote ? QUOTE_STEPS : ORDER_STEPS;
  if (!keys.includes(order.status)) return { steps: [], current: null, outside: { status: pill.status, label: pill.label } };
  return { steps: keys.map((key) => ({ key, label: SALES_ORDER_STATUS_PILL[key].label })), current: order.status, outside: null };
}

// Confirm / cancel / start-production — no body, just an action call.
// Fakturera is now a Link into the invoice module (Task 9), not an action call.
type SalesAction = "confirm" | "cancel" | "start-production" | "reopen" | "create-order";

export function SalesOrderDetail({
  order,
  rows,
  locations,
  deliveryAddresses,
  registers,
  freightEnabled,
  pageTitle,
  number,
  note,
  help,
  tabs = [],
}: SalesOrderDetailProps) {
  const router = useRouter();
  const canSell = useCan()(["forsaljning"]);
  const canSeePrices = useCan()(["office"]);
  const [freightOpen, setFreightOpen] = useState(false);
  const dims = useDimensions();
  const [freight, setFreight] = useState<OrderFreight | null>(null);
  const reloadFreight = useCallback(() => {
    if (!freightEnabled) return;
    apiFetch<OrderFreight>(`/api/v1/sales-orders/${order.id}/freight`)
      .then(setFreight)
      .catch(() => setFreight(null));
  }, [freightEnabled, order.id]);
  useEffect(reloadFreight, [reloadFreight]);
  // "Skapa tillverkningsorder" posts to the manufacturing module, which only
  // Tillverkning may write — hidden for everyone else.
  const canCreateMo = useCan()(["tillverkning"]);
  // Kvalitet: Reklamera per orderrad, once the order is a confirmed order.
  const canReclaim =
    useCan()(["kvalitet"]) && ["confirmed", "in_production", "delivered", "invoiced"].includes(order.status);
  // Leveranstidskontroll is open to Försäljning and Tillverkning alike.
  const canCheckDelivery = useCan()(["forsaljning", "tillverkning"]);
  // Leveransläge: only an order whose rows are a demand has one, and it is
  // read again whenever the card is (router.refresh() hands in new props).
  const showOutlook = canCheckDelivery && OUTLOOK_ORDER_STATUSES.includes(order.status);
  const deliveryOutlook = useDeliveryOutlook(order.id, showOutlook, rows);
  const [dtcOpen, setDtcOpen] = useState(false);
  // Skapa det som saknas (KO → TO → inköp): the seller, the planner and the
  // purchaser read it; the dialog says what the user may not create.
  const canSupply = useCan()(["forsaljning", "tillverkning", "inkop"]) && (SUPPLY_ORDER_STATUSES as readonly string[]).includes(order.status);
  const [supplyOpen, setSupplyOpen] = useState(false);
  // Kundorderns ändringar följer med (KO → TO → inköp etapp 5): what was
  // made for a row or the order, asked for when a row goes, the order is
  // cancelled, a quantity goes down or a date moves.
  const followUpOpen = FOLLOW_UP_ORDER_STATUSES.has(order.status);
  const [followUpTarget, setFollowUpTarget] = useState<SalesFollowUpTarget | null>(null);
  const [rowChange, setRowChange] = useState<RowChangeFollowUp | null>(null);
  const [replanTarget, setReplanTarget] = useState<ReplanStructureTarget | null>(null);
  const fetchFollowUp = (rowId?: string) =>
    apiFetch<SalesFollowUp>(`/api/v1/sales-orders/${order.id}/follow-up${rowId ? `?rowId=${rowId}` : ""}`);
  // After a change that moved what the row asks for: the reductions (Antal
  // ner) and the replans (a new date) — only for the planner, who may act.
  async function askRowChange(rowId: string | undefined, asks: { quantityDown: boolean; dateChanged: boolean }) {
    if (!canCreateMo || !followUpOpen || (!asks.quantityDown && !asks.dateChanged)) return;
    const followUp = await fetchFollowUp(rowId).catch(() => null);
    if (!followUp) return;
    const reductions = asks.quantityDown ? followUp.reductions : [];
    const replans = asks.dateChanged ? followUp.replans : [];
    if (reductions.length > 0 || replans.length > 0) setRowChange({ followUp, reductions, replans });
  }
  const [dtcBusy, setDtcBusy] = useState(false);
  const [dtcError, setDtcError] = useState<string | null>(null);
  const dtcInFlight = useRef(false);
  const pill = SALES_ORDER_STATUS_PILL[order.status];
  // Rows stay editable until the order is delivered/invoiced/cancelled;
  // per-row guards (quantity ≥ delivered, no delete with deliveries) are
  // enforced by the API and mirrored in the UI below.
  const rowsEditable = order.status === "quote" || order.status === "ordered" || order.status === "confirmed" || order.status === "in_production";

  // Ångra ändringar in the header: mounts the editor afresh from the order.
  const [headerReset, setHeaderReset] = useState(0);
  const [modal, setModal] = useState<"addRow" | "deliver" | "createMo" | "lose" | "changeCustomer" | null>(null);
  // Byt kund: what the last change did — the reminder to send the new
  // customer its document and the rows to look over, until it is closed.
  const [customerChange, setCustomerChange] = useState<CustomerChangePreview | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [rowPending, setRowPending] = useState(false);
  // E3: the row "Skapa tillverkningsorder" was invoked for — read by the
  // createMo modal below.
  const [moRow, setMoRow] = useState<SalesOrderRow | null>(null);
  // Ändra konfiguration: the row being reconfigured, its template and the stored choices.
  const [reconfigure, setReconfigure] = useState<{
    row: SalesOrderRow;
    template: Article;
    initial: ConfiguratorSelection;
    notice: string | undefined;
  } | null>(null);
  const [configureKey, setConfigureKey] = useState(0);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionPending, setActionPending] = useState<SalesAction | null>(null);
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [editQuantity, setEditQuantity] = useState("");
  const [editPrice, setEditPrice] = useState("");
  const [editDiscountPercent, setEditDiscountPercent] = useState("0");
  const [editUnitId, setEditUnitId] = useState("");
  const [editDeliveryDate, setEditDeliveryDate] = useState("");
  // Önskat leveransdatum on the row (etapp 3): the row's own Leveransdatum
  // follows it in the editor while the row's saved dates followed (and the
  // Leveransdatum field is untouched) — both fields are in view.
  const [editRequestedDate, setEditRequestedDate] = useState("");
  const [editDeliveryFollows, setEditDeliveryFollows] = useState(false);
  // C3: mirrors AddRowForm's priceTouched — set once the operator types in
  // the price/discount field for the row being edited, so a quantity edit
  // afterwards never silently overwrites it ("manuellt vinner"). Reset
  // whenever edit mode is (re)opened.
  const [editPriceTouched, setEditPriceTouched] = useState(false);
  // Osparade ändringar: the row's values when Ändra was opened. Price and
  // discount count through editPriceTouched (the quote may refill them).
  const [editStart, setEditStart] = useState<{ quantity: string; unitId: string; date: string; requested: string } | null>(null);
  const rowEditDirty =
    editingRowId !== null &&
    editStart !== null &&
    (editPriceTouched ||
      editQuantity !== editStart.quantity ||
      editUnitId !== editStart.unitId ||
      editDeliveryDate !== editStart.date ||
      editRequestedDate !== editStart.requested);
  useUnsavedGuard(rowEditDirty);
  // A row open in Ändra blocks the flow buttons (Bekräfta, Leverera, Avbryt
  // …): Bekräfta confirmed the offert with the unsaved quantity and dropped
  // the edit without a word, and Leverera/Avbryt left the row's fields
  // stranded without Spara/Avbryt (webbgranskningen 2026-11-11).
  const rowEditOpen = editingRowId !== null;
  const rowEditTitle = rowEditOpen ? "Spara eller avbryt raden du ändrar först" : undefined;
  // + Ny rad straight in the rows table (Programramen steg 3); a configurable
  // article and Fler fält… open Lägg till rad with the article chosen.
  const [addRowInitial, setAddRowInitial] = useState<{ article: Article | null; quantity: string }>({ article: null, quantity: "1" });
  const entryEnabled = rowsEditable && canSell;
  const entry = useSalesRowEntry({
    orderId: order.id,
    customerId: order.customerId,
    revision: order.revision,
    disabled: rowEditOpen,
    onDialog: (article, quantity) => {
      setAddRowInitial({ article, quantity });
      setModal("addRow");
    },
  });
  const entryAlready = alreadyOnDocumentText(rows, entry.article?.id, salesDocumentKind(order) === "quote" ? "offerten" : "ordern");
  // The tracks that hold inputs widen while a row is edited (the entry row's
  // inputs are compact and fit the normal tracks).
  const inputsOpen = editingRowId !== null;
  // The order left the editable statuses (delivered, cancelled …) — close an
  // open edit so its fields and the unsaved-changes guard go with it.
  useEffect(() => {
    if (!rowsEditable) {
      setEditingRowId(null);
      setEditStart(null);
    }
  }, [rowsEditable]);
  // The latest price-quote answer that filled the edit fields (Kalkylpris source and text).
  const [editQuote, setEditQuote] = useState<PriceQuote | null>(null);
  // The article behind the row being edited — fetched so the unit dropdown
  // knows the base unit + alternative units.
  const [editArticle, setEditArticle] = useState<Article | null>(null);
  const editUnitOptions = useUnitOptions(editArticle);
  const editFactor = editUnitOptions.find((o) => o.value === editUnitId)?.factor ?? 1;
  const editRequestSeq = useRef(0);
  // The touched flag as it is when a prefill response LANDS — the effect's
  // closure holds it as it was when the request left, so a price typed while
  // the request was in flight would otherwise be overwritten ("manuellt vinner").
  const editPriceTouchedNow = useRef(editPriceTouched);
  editPriceTouchedNow.current = editPriceTouched;
  // The base quantity the shown price belongs to — the row's own when Ändra
  // opens, then each quoted quantity (lib/rowRequote.ts: 10 → 100 → 10 comes
  // back to the 10-tier, a pure unit switch never reprices, and nothing is
  // asked before the article's units have loaded).
  const editPricedBaseQuantityRef = useRef(0);
  // The row's stored base quantity and price while Ändra is open.
  const editStoredRef = useRef({ quantity: 0, price: 0 });

  const deliverable = rows.filter((r) => Number(r.quantityDelivered) < Number(r.quantityOrdered));
  // A row whose article is manufactured (a beställningsvara's template is) —
  // the same rule as Skapa TO and the server's orderHasProduction.
  const hasProductionRow = rows.some((r) => r.articleType === "manufactured");
  // Valuta: the order's prices are in its currency; the rate (SEK per 1 unit,
  // 1 for SEK) converts them to SEK for the täckningsbidrag (the self cost is
  // SEK) and the order value in SEK.
  const orderRate = Number(order.exchangeRate);
  const foreign = order.currency !== SEK;
  // Quantity and price are both stored in the article's base unit, so the
  // line amount is the same number whichever unit the row is displayed in.
  const total = rows.reduce(
    (sum, r) => sum + Number(r.quantityOrdered) * Number(r.unitPrice) * (1 - Number(r.discountPercent) / 100),
    0
  );
  // Moms på offert och kundorder: the server's summary (rounded per row like
  // the invoice) — also the table footer's Summa, so the two never differ by
  // an öre. Office data, like every price on the card.
  const vatSummary = canSeePrices ? (order.vatSummary ?? null) : null;
  // Täckningsbidrag for the order. Rows whose article has no saved
  // pre-calculation are counted separately rather than treated as costing
  // nothing — see lib/margin.ts.
  const orderMargin = sumMargins(
    rows.map((r) =>
      computeLineMargin({
        quantity: Number(r.quantityOrdered),
        // SEK: the price is converted with the order's rate before it is
        // measured against the (SEK) self cost.
        unitPrice: Number(r.unitPrice) * orderRate,
        discountPercent: Number(r.discountPercent),
        selfCostPerUnit: r.selfCostPerUnit,
      })
    )
  );

  const configuredCostDates = [
    ...new Set(
      rows
        .filter((r) => r.configuration && r.selfCostPerUnit !== null && r.selfCostCalculatedAt)
        .map((r) => formatStockholmDate(r.selfCostCalculatedAt))
    ),
  ].sort();
  // A configured row whose structure carries no cost (or whose förkalkyl
  // failed when the row was priced — never a reason to refuse the sale) is
  // named as such rather than folded into the generic count.
  const configuredWithoutCost = rows.filter((r) => r.configuration && r.selfCostPerUnit === null).length;

  // C3 price/discount prefill for the row being edited: when the quantity
  // changes and the operator hasn't touched price/discount themselves, ask
  // the price chain again (the article never changes in edit mode). Same
  // request-sequence race guard as AddRowForm/NewQuoteForm below.
  useEffect(() => {
    if (editingRowId === null || editPriceTouched || !editArticle) return;
    const requote = requoteFor({
      quantity: editQuantity,
      unitId: editUnitId,
      unitOptions: editUnitOptions,
      pricedBaseQuantity: editPricedBaseQuantityRef.current,
    });
    if (!requote) return;
    const { base: baseQuantity, factor } = requote;
    // Claimed up front so an answer without a price isn't re-asked on every
    // unrelated rerender; a later quantity change asks again.
    editPricedBaseQuantityRef.current = baseQuantity;
    const seq = ++editRequestSeq.current;
    const editedRow = rows.find((r) => r.id === editingRowId);
    if (editedRow?.configuration) {
      // A configured row is priced by the configurator (staffel at the new quantity), not the price chain.
      apiFetch<ConfiguratorEvaluation>(`/api/v1/configurator/${editedRow.articleId}/evaluate`, {
        method: "POST",
        body: JSON.stringify({
          selection: selectionFromEntries(editedRow.configuration.selection),
          customerId: order.customerId,
          quantity: baseQuantity,
          // Valuta: the order's currency and rate.
          currency: order.currency,
          ...(foreign ? { exchangeRate: orderRate } : {}),
        }),
      })
        .then((evaluation) => {
          if (seq !== editRequestSeq.current) return;
          // Said now rather than at Spara, where the server refuses the same
          // quantity change: choices the template no longer accepts, or a
          // template that resolves them to another configuration than the
          // row shows (a förval added since — its price would include it).
          if (!evaluation.valid) {
            setRowError(`Konfigurationen är inte längre giltig: ${evaluation.errors.join("; ") || "okänt fel"} — använd Ändra konfiguration.`);
            return;
          }
          if (evaluation.key !== editedRow.configuration?.key) {
            setRowError(apiErrorMessage({ code: "row-configuration-outdated" }, ""));
            return;
          }
          setRowError(null);
          if (evaluation.price.unitPrice === null || editPriceTouchedNow.current) return;
          setEditQuote(null);
          setEditPrice(String(toUnitPrice(evaluation.price.unitPrice, factor)));
          setEditDiscountPercent(String(evaluation.price.discountPercent));
        })
        .catch((err) => {
          if (seq === editRequestSeq.current) setRowError(apiErrorMessage(err, "Konfigurationen kunde inte prissättas för det nya antalet"));
        });
      return;
    }
    apiFetch<PriceQuote>(
      // Valuta: salesOrderId — the order's own currency and rate decide.
      priceQuotePath({ customerId: order.customerId, articleId: editArticle.id, quantity: baseQuantity, salesOrderId: order.id })
    )
      .then((quote) => {
        if (seq !== editRequestSeq.current || editPriceTouchedNow.current) return;
        setEditQuote(quote);
        if (!quote.price) return;
        setEditPrice(String(toUnitPrice(quote.price.unitPrice, factor)));
        setEditDiscountPercent(String(quote.price.discountPercent));
      })
      .catch(() => {
        // Best-effort prefill — silently leave the fields untouched on error.
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingRowId, editQuantity, editUnitId, editUnitOptions, editPriceTouched, editArticle, order.customerId]);

  const deliveryText = order.deliveryAddress
    ? [
        order.deliveryAddressLabel,
        order.deliveryAddress,
        [order.deliveryPostalCode, order.deliveryCity].filter(Boolean).join(" "),
      ]
        .filter(Boolean)
        .join(", ")
    : null;

  function refresh() {
    setModal(null);
    router.refresh();
  }

  // Reklamera: Ny avvikelse prefilled from the row — a button of its own on a
  // row that cannot be edited any more, an item in the row's ⋯ menu otherwise
  // (RowDeviationLink hides itself without Kvalitet).
  function reclaimParams(row: SalesOrderRow): NewDeviationParams {
    return {
      type: "customer",
      customerId: order.customerId,
      salesOrderId: order.id,
      salesOrderRowId: row.id,
      articleId: row.articleId,
    };
  }

  // E3: Skapa TO sits in the row's I tillverkning cell — only manufactured
  // articles, only once the order is confirmed/in_production
  // (createFromSalesOrderRow rejects quote with LinkedOrderStatusError), and
  // only while part of the row is neither covered by TOs nor delivered.
  function offersCreateMo(row: SalesOrderRow): boolean {
    return (
      canCreateMo &&
      editingRowId !== row.id &&
      row.articleType === "manufactured" &&
      (order.status === "confirmed" || order.status === "in_production") &&
      moRemaining(row) > 0 &&
      Number(row.quantityDelivered) < Number(row.quantityOrdered)
    );
  }

  async function startEditRow(row: SalesOrderRow) {
    // Switching rows dropped the first row's changes without a word.
    if (rowEditDirty && !(await confirmDialog("Raden du ändrar har osparade ändringar. Släppa dem?"))) return;
    const initialQuantity = String(toUnitQuantity(Number(row.quantityOrdered), row.unitFactor));
    setRowError(null);
    setEditingRowId(row.id);
    setEditQuantity(initialQuantity);
    // quantityOrdered is already stored in the article's base unit — the
    // stored price belongs to it.
    editPricedBaseQuantityRef.current = Number(row.quantityOrdered);
    editStoredRef.current = { quantity: Number(row.quantityOrdered), price: Number(row.unitPrice) };
    setEditPrice(String(toUnitPrice(Number(row.unitPrice), row.unitFactor)));
    setEditDiscountPercent(String(Number(row.discountPercent)));
    setEditPriceTouched(false);
    setEditQuote(null);
    setEditUnitId(row.unitId ?? "");
    setEditDeliveryDate(row.expectedDeliveryDate ?? "");
    setEditRequestedDate(row.requestedDeliveryDate ?? "");
    setEditDeliveryFollows(deliveryDateFollowsRequested(row));
    setEditStart({
      quantity: initialQuantity,
      unitId: row.unitId ?? "",
      date: row.expectedDeliveryDate ?? "",
      requested: row.requestedDeliveryDate ?? "",
    });
    setEditArticle(null);
    apiFetch<Article>(`/api/v1/articles/${row.articleId}`).then(setEditArticle).catch(() => {});
  }

  // From the stored row while the entry still shows it, so switching units
  // never moves the quantity or price by a rounding (convertStored…).
  function switchEditUnit(option: UnitOption) {
    const stored = editStoredRef.current;
    setEditQuantity((q) => convertStoredQuantityInput(q, editFactor, option.factor, stored.quantity));
    setEditPrice((p) => convertStoredPriceInput(p, editFactor, option.factor, stored.price));
    setEditUnitId(option.value);
  }

  function openCreateMo(row: SalesOrderRow) {
    setMoRow(row);
    setModal("createMo");
  }

  async function openReconfigure(row: SalesOrderRow) {
    setActionError(null);
    try {
      if (row.configuration) {
        const template = await apiFetch<Article>(`/api/v1/articles/${row.configuration.templateArticleId}`);
        setReconfigure({
          row,
          template,
          initial: selectionFromEntries(row.configuration.selection),
          notice: "Ett handskrivet à-pris ersätts av konfigurationens pris.",
        });
      } else {
        const variantOf = await apiFetch<VariantOf>(`/api/v1/articles/${row.articleId}/variant-of`);
        const template = await apiFetch<Article>(`/api/v1/articles/${variantOf.templateArticleId}`);
        setReconfigure({ row, template, initial: selectionFromEntries(variantOf.selection), notice: undefined });
      }
      setConfigureKey((k) => k + 1);
    } catch (err) {
      setActionError(apiErrorMessage(err, "Kunde inte öppna konfigurationen"));
    }
  }

  // A failure is thrown back to ConfigureModal, which shows it and keeps the
  // dialog open with the choices (a 409 must not throw them away).
  async function saveReconfigure(draft: RowConfigurationDraft) {
    if (!reconfigure) return;
    const bumpRevision = await askBumpRevision(order.revision);
    await apiFetch(`/api/v1/sales-orders/${order.id}/rows/${reconfigure.row.id}/configuration`, {
      method: "PUT",
      body: JSON.stringify({ selection: draft.selection, bumpRevision }),
    });
    setReconfigure(null);
    router.refresh();
  }

  async function saveRow(row: SalesOrderRow) {
    if (!editStart) return;
    // Only what was changed (webbgranskningen 2026-11-11): an untouched
    // quantity and unit are left out, so the server never re-converts them
    // with the article's CURRENT factor (a changed factor moved the quantity,
    // a removed unit gave every Ändra 400 invalid-unit), and untouched price
    // fields are left out by omitUnitPriceOnEdit.
    const unitChanged = editUnitId !== editStart.unitId;
    const quantityTouched = unitChanged || editQuantity !== editStart.quantity;
    const sendPrice = !omitUnitPriceOnEdit({
      priceTouched: editPriceTouched,
      quantityChanged:
        quantityTouched &&
        enteredBaseQuantity(Number(editQuantity), editFactor, Number(row.quantityOrdered)) !== Number(row.quantityOrdered),
      quote: editQuote,
    });
    const dateChanged = editDeliveryDate !== editStart.date;
    const wishChanged = editRequestedDate !== editStart.requested;
    // Antal ner: the stored base quantity against the entered one.
    const quantityDown =
      quantityTouched && enteredBaseQuantity(Number(editQuantity), editFactor, Number(row.quantityOrdered)) < Number(row.quantityOrdered);
    const hasOrders = row.manufacturingOrders.length > 0;
    if (!quantityTouched && !sendPrice && !dateChanged && !wishChanged) {
      setEditingRowId(null);
      setEditStart(null);
      return;
    }
    const bumpRevision = await askBumpRevision(order.revision);
    setRowError(null);
    setRowPending(true);
    try {
      await apiFetch(`/api/v1/sales-orders/${order.id}/rows/${row.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          ...(quantityTouched ? { quantity: Number(editQuantity) } : {}),
          ...(unitChanged ? { unitId: editUnitId === "" ? null : editUnitId } : {}),
          ...(sendPrice ? { unitPrice: Number(editPrice), discountPercent: Number(editDiscountPercent) } : {}),
          ...(dateChanged ? { expectedDeliveryDate: editDeliveryDate || null } : {}),
          ...(wishChanged ? { requestedDeliveryDate: editRequestedDate || null } : {}),
          bumpRevision,
        }),
      });
      setEditingRowId(null);
      setEditStart(null);
      router.refresh();
      if (hasOrders) void askRowChange(row.id, { quantityDown, dateChanged });
    } catch (err) {
      setRowError(apiErrorMessage(err, "Kunde inte spara raden"));
      // The order's påslag changed meanwhile: the header shows the new ones
      // after a reload (the error text says the order has been read again).
      if (err instanceof ApiError && err.code === "sales-order-markups-changed") router.refresh();
    } finally {
      setRowPending(false);
    }
  }

  async function removeRow(row: SalesOrderRow) {
    // What was made for the row goes with it — or stays — in one go: the
    // dialog is the confirmation then (a TO linked to the row, even a
    // cancelled one, would otherwise refuse the delete).
    if (followUpOpen) {
      const followUp = await fetchFollowUp(row.id).catch(() => null);
      if (followUp && hasMadeForIt(followUp)) {
        const bumpRevision = await askBumpRevision(order.revision);
        setFollowUpTarget({ action: { action: "remove_row", rowId: row.id }, followUp, articleNumber: row.articleNumber, bumpRevision });
        return;
      }
    }
    const hasChargeRow = rows.some(
      (r) => r.setupForRowId === row.id && Number(r.quantityDelivered) === 0
    );
    if (
      !(await confirmDelete(
        `Ta bort ${row.articleNumber} ur ordern?${hasChargeRow ? " Den tillhörande ställkostnadsraden tas bort med den." : ""}`
      ))
    )
      return;
    const bumpRevision = await askBumpRevision(order.revision);
    setRowError(null);
    setRowPending(true);
    try {
      await apiFetch(`/api/v1/sales-orders/${order.id}/rows/${row.id}?bumpRevision=${bumpRevision}`, {
        method: "DELETE",
      });
      router.refresh();
    } catch (err) {
      setRowError(apiErrorMessage(err, "Kunde inte ta bort raden"));
    } finally {
      setRowPending(false);
    }
  }

  // "Använd datumet" in Leveranstidskontroll: sets the order's expected delivery date.
  // One write at a time: the ref closes the gap before the busy state is
  // rendered (a double click, the box and the dialog).
  async function useCheckedDate(date: string) {
    if (dtcInFlight.current) return;
    dtcInFlight.current = true;
    setDtcError(null);
    setDtcBusy(true);
    try {
      const bumpRevision = await askBumpRevision(order.revision);
      await apiFetch(`/api/v1/sales-orders/${order.id}`, {
        method: "PATCH",
        body: JSON.stringify({ expectedDeliveryDate: date, bumpRevision }),
      });
      setDtcOpen(false);
      router.refresh();
      if (date !== order.expectedDeliveryDate && rows.some((r) => r.manufacturingOrders.length > 0)) {
        void askRowChange(undefined, { quantityDown: false, dateChanged: true });
      }
    } catch (err) {
      setDtcError(apiErrorMessage(err, "Kunde inte sätta leveransdatumet"));
    } finally {
      dtcInFlight.current = false;
      setDtcBusy(false);
    }
  }

  // Öppna igen: a lost quote becomes a quote again (the loss registration is
  // cleared; the event log keeps the old reason).
  async function reopenQuote() {
    if (!(await confirmDialog(`Öppna ${order.orderNumber} igen? Förlustorsaken rensas och offerten blir en öppen offert.`, { confirmLabel: "Öppna igen" }))) return;
    setActionError(null);
    setActionPending("reopen");
    try {
      await apiFetch(`/api/v1/sales-orders/${order.id}/reopen`, { method: "POST" });
      router.refresh();
    } catch (err) {
      setActionError(apiErrorMessage(err, "Kunde inte öppna offerten igen"));
    } finally {
      setActionPending(null);
    }
  }

  // Skapa kundorder: copies the quote's rows and prices to a new order; the
  // quote stays (status Order) and can give more orders.
  async function createOrderFromQuote() {
    if (!(await confirmDialog(`Skapa en kundorder av offert ${order.quoteNumber ?? order.orderNumber}? Raderna och priserna kopieras.`, { confirmLabel: "Skapa kundorder" }))) return;
    setActionError(null);
    setActionPending("create-order");
    try {
      const created = await apiFetch<{ id: string; orderNumber: string }>(`/api/v1/sales-orders/${order.id}/create-order`, { method: "POST" });
      router.push(`/forsaljning/ordrar/${created.id}`);
    } catch (err) {
      setActionError(apiErrorMessage(err, "Kunde inte skapa kundordern"));
      setActionPending(null);
    }
  }

  async function runAction(action: SalesAction) {
    // Avbryt order with what was made for it (the handelsvara's Utkast IO
    // rows, a linked TO): the follow-up dialog is the confirmation then.
    if (action === "cancel" && followUpOpen) {
      const followUp = await fetchFollowUp().catch(() => null);
      if (followUp && hasMadeForIt(followUp)) {
        setFollowUpTarget({ action: { action: "cancel_order" }, followUp, bumpRevision: false });
        return;
      }
    }
    if (action === "cancel") {
      const what = order.status === "quote" ? "offerten" : "ordern";
      if (!(await confirmDialog(`Avbryta ${what} ${order.orderNumber}? En avbruten ${what === "offerten" ? "offert" : "order"} kan inte öppnas igen.`, { confirmLabel: order.status === "quote" ? "Avbryt offert" : "Avbryt order", danger: true }))) return;
    }
    setActionError(null);
    setActionPending(action);
    try {
      await apiFetch(`/api/v1/sales-orders/${order.id}/${action}`, { method: "POST" });
      // Bekräfta gives the offert its KO number — continue on the order card.
      if (action === "confirm") router.push(`/forsaljning/ordrar/${order.id}`);
      else router.refresh();
    } catch (err) {
      setActionError(apiErrorMessage(err, "Åtgärden misslyckades"));
    } finally {
      setActionPending(null);
    }
  }

  return (
    <div>
      <DocumentActionBar
        label={order.orderNumber}
        pill={pill}
        error={actionError}
        trailing={
          order.status === "ordered" ? undefined : (
            <ManualStatusChange
              endpoint={`/api/v1/sales-orders/${order.id}`}
              statuses={MANUAL_SALES_ORDER_STATUSES}
              current={order.status}
              onDone={() => router.refresh()}
              disabled={rowEditOpen}
              title={rowEditTitle}
            />
          )
        }
      >
        {freightEnabled && canSell && rowsEditable && (
          <Button type="button" variant="secondary" disabled={rowEditOpen} title={rowEditTitle} onClick={() => setFreightOpen(true)}>
            Kontrollera fraktpris
          </Button>
        )}

        {canCheckDelivery && rowsEditable && (
          <Button
            type="button"
            variant="secondary"
            disabled={rowEditOpen}
            title={rowEditTitle}
            onClick={() => {
              setDtcError(null);
              setDtcOpen(true);
            }}
          >
            Leveranstidskontroll
          </Button>
        )}

        {(order.status === "quote" || order.status === "ordered") && canSell && (
          <Button type="button" variant="primary" disabled={actionPending !== null || rowEditOpen} title={rowEditTitle} onClick={createOrderFromQuote}>
            {actionPending === "create-order" ? "Arbetar…" : "Skapa kundorder"}
          </Button>
        )}

        {/* Only when something is to be manufactured (the user's choice
            2026-11-29) — an order of purchased articles is delivered
            straight from Bekräftad. */}
        {canSupply && (
          <Button type="button" variant="secondary" disabled={rowEditOpen} title={rowEditTitle} onClick={() => setSupplyOpen(true)}>
            Skapa det som saknas…
          </Button>
        )}

        {order.status === "confirmed" && hasProductionRow && (
          <Button
            type="button"
            variant={deliverable.length > 0 ? "secondary" : "primary"}
            disabled={actionPending !== null || rowEditOpen}
            title={rowEditTitle}
            onClick={() => runAction("start-production")}
          >
            {actionPending === "start-production" ? "Arbetar…" : "Starta tillverkning"}
          </Button>
        )}

        {(order.status === "confirmed" || order.status === "in_production") && (
          <>
            {deliverable.length > 0 && (
              <Button type="button" variant="primary" disabled={rowEditOpen} title={rowEditTitle} onClick={() => setModal("deliver")}>
                Leverera
              </Button>
            )}
            <Link
              href={`/forsaljning/utleverans?order=${order.id}`}
              className={`${buttonStyles.button} ${buttonStyles.ghost}`}
            >
              Utleveransrutinen
            </Link>
          </>
        )}

        {order.status === "delivered" && (
          <Link
            // Fakturakund: the flag and the customer are the PAYING customer's.
            href={
              order.customerCollectiveInvoicing
                ? `/forsaljning/samlingsfakturering?customerId=${order.billToCustomerId ?? order.customerId}`
                : `/forsaljning/fakturor?orderId=${order.id}`
            }
            className={`${buttonStyles.button} ${buttonStyles.ghost}`}
          >
            Fakturera
          </Link>
        )}

        {order.status === "quote" && canSell && (
          <Button type="button" variant="secondary" disabled={actionPending !== null || rowEditOpen} title={rowEditTitle} onClick={() => setModal("lose")}>
            Förlorad…
          </Button>
        )}

        {(order.status === "quote" || order.status === "confirmed" || order.status === "in_production") && canSell && (
          <Button
            type="button"
            variant="secondary"
            disabled={actionPending !== null || rowEditOpen}
            title={rowEditTitle}
            onClick={() => setModal("changeCustomer")}
          >
            Byt kund…
          </Button>
        )}

        {order.status === "lost" && canSell && (
          <Button type="button" variant="primary" disabled={actionPending !== null} onClick={reopenQuote}>
            {actionPending === "reopen" ? "Arbetar…" : "Öppna igen"}
          </Button>
        )}

        {/* A Bekräftad order that has been partly delivered cannot be
            cancelled (the server refuses it too). */}
        {(order.status === "quote" || (order.status === "confirmed" && !rows.some((r) => Number(r.quantityDelivered) > 0))) && (
          <Button type="button" variant="danger" disabled={actionPending !== null || rowEditOpen} title={rowEditTitle} onClick={() => runAction("cancel")}>
            {actionPending === "cancel" ? "Arbetar…" : order.status === "quote" ? "Avbryt offert" : "Avbryt order"}
          </Button>
        )}
      </DocumentActionBar>

      <DocumentIdentity
        pageTitle={pageTitle}
        number={number}
        pill={pill}
        note={note}
        help={help}
        title={order.customerName}
        titleHref={`/kunder/${order.customerId}`}
        steps={<StatusStepper {...salesSteps(order)} />}
      />

      {showOutlook && <DeliveryOutlookHead state={deliveryOutlook} />}
      {canSupply && <SupplyHint salesOrderId={order.id} refreshKey={rows} onOpen={() => setSupplyOpen(true)} />}

      {/* Leveranstid on the quote card (S23): an estimate that books nothing;
          Använd datumet sets Leveransdatum like the dialog does. */}
      {order.status === "quote" && rows.length > 0 && (
        <DeliveryTimeBox
          request={{ salesOrderId: order.id }}
          withCustomer
          onUseDate={useCheckedDate}
          useDateBusy={dtcBusy}
          useDateError={dtcOpen ? null : dtcError}
          rowsWithOwnDate={rows.filter((r) => r.expectedDeliveryDate).length}
          refreshKey={JSON.stringify([
            order.customerId,
            order.revision,
            // Håller / Håller inte: the server answers against the saved dates
            // (Leveransdatum, and the customer's wish beside it).
            order.expectedDeliveryDate ?? null,
            order.requestedDeliveryDate ?? null,
            rows.map((r) => [
              r.id,
              r.articleId,
              r.quantityOrdered,
              r.unitId ?? null,
              r.configuration ?? null,
              r.expectedDeliveryDate ?? null,
              r.requestedDeliveryDate ?? null,
            ]),
          ])}
        />
      )}

      {customerChange && (
        <FormNotice style={{ marginBottom: 12 }}>
          Kunden är bytt till {customerChange.to.customerName}.{" "}
          {customerChange.documentKind === "quote"
            ? "Skicka en ny offert till kunden."
            : "Skicka en ny orderbekräftelse till kunden."}
          {customerChange.rows.some((r) => r.review) &&
            ` Se över priset på ${customerChange.rows
              .filter((r) => r.review)
              .map((r) => r.articleNumber)
              .join(", ")}.`}{" "}
          <Button type="button" size="small" variant="ghost" onClick={() => setCustomerChange(null)}>
            Stäng
          </Button>
        </FormNotice>
      )}

      {rowsEditable && canSell ? (
        <SalesHeaderEditor
          key={`${headerSignature(order)}|${headerReset}`}
          order={order}
          rowCount={rows.length}
          rows={rows}
          deliveryAddresses={deliveryAddresses}
          registers={registers}
          onDone={() => router.refresh()}
          onReload={() => router.refresh()}
          onReset={() => setHeaderReset((n) => n + 1)}
          // Leveransdatum moved with Önskat: the TOs' follow-up as after Använd.
          onDeliveryDateChanged={() => {
            if (rows.some((r) => r.manufacturingOrders.length > 0)) void askRowChange(undefined, { quantityDown: false, dateChanged: true });
          }}
        />
      ) : (
        <DocumentHeaderCard
          fields={[
            { label: "Kund", value: order.customerName, href: `/kunder/${order.customerId}` },
            ...(order.sourceQuote
              ? [
                  {
                    label: "Offertnummer",
                    value: <GatedLink href={`/forsaljning/offerter/${order.sourceQuote.id}`}>{order.sourceQuote.quoteNumber}</GatedLink>,
                  },
                ]
              : []),
            ...customerNumberFields(order),
            { label: "Referens", value: order.customerReference },
            ...headerDimensionFields(order, dims),
            ...(foreign
              ? [{ label: "Kurs", value: `1 ${order.currency} = ${formatRate(order.exchangeRate)} kr` }]
              : []),
            ...(order.requestedDeliveryDate ? [{ label: "Önskat leveransdatum", value: order.requestedDeliveryDate }] : []),
            { label: "Leveransdatum", value: order.expectedDeliveryDate },
            ...(order.generalMarkupPercent != null
              ? [{ label: "Generellt påslag", value: `${Number(order.generalMarkupPercent).toLocaleString("sv-SE")} %` }]
              : []),
            ...(order.materialMarkupPercent != null
              ? [{ label: "Materialpåslag", value: `${Number(order.materialMarkupPercent).toLocaleString("sv-SE")} %` }]
              : []),
            ...((order.status === "quote" || order.status === "ordered")
              ? [
                  {
                    label: "Giltig t.o.m.",
                    value: order.quoteValidUntil ? (
                      <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        {order.quoteValidUntil}
                        {isQuoteExpired(order.status, order.quoteValidUntil) && <QuoteExpiredBadge />}
                      </span>
                    ) : null,
                  },
                ]
              : []),
            ...(order.status === "lost"
              ? [
                  {
                    label: "Förlustorsak",
                    value: order.lostReasonName
                      ? `${order.lostReasonCode ? `${order.lostReasonCode} · ` : ""}${order.lostReasonName}`
                      : "Ingen orsak angiven",
                  },
                  {
                    label: "Markerad förlorad",
                    value: order.lostAt
                      ? `${formatStockholmDateTime(order.lostAt)}${order.lostByName ? ` av ${order.lostByName}` : ""}`
                      : null,
                  },
                  { label: "Kommentar", value: order.lostNote, wide: true },
                ]
              : []),
            { label: "Leveransvillkor", value: termsLabel(order.deliveryTermCode, order.deliveryTermName) },
            { label: "Betalningsvillkor", value: termsLabel(order.paymentTermCode, order.paymentTermName) },
            ...(order.invoiceCustomer
              ? [
                  {
                    label: "Fakturakund",
                    value: (
                      <GatedLink href={`/kunder/${order.invoiceCustomer.id}`}>
                        {order.invoiceCustomer.customerNumber} {order.invoiceCustomer.name}
                      </GatedLink>
                    ),
                  },
                ]
              : []),
            { label: "Speditör", value: termsLabel(order.carrierCode, order.carrierName) },
            { label: "Leveransadress", value: deliveryText, wide: true },
          ]}
          note={order.note}
        />
      )}

      <CardTabs
        label={salesDocumentKind(order) === "quote" ? "Offertens delar" : "Orderns delar"}
        tabs={[
          {
            key: "rader",
            label: "Rader",
            count: rows.length,
            node: (
              <>
      {order.ordersFromQuote && order.ordersFromQuote.length > 0 && (
        <section>
          <SectionHeading spaced>Ordrar från offerten</SectionHeading>
          <Table<NonNullable<SalesOrder["ordersFromQuote"]>[number]>
            columns={[
              { key: "orderNumber", label: "Kundorder", width: "1fr" },
              { key: "status", label: "Status", width: "1fr" },
              { key: "createdAt", label: "Skapad", width: "1fr" },
            ]}
            rows={order.ordersFromQuote}
            renderCell={(o, key) => {
              if (key === "orderNumber") return <GatedLink href={`/forsaljning/ordrar/${o.id}`}>{o.orderNumber}</GatedLink>;
              if (key === "status") {
                const pill = SALES_ORDER_STATUS_PILL[o.status];
                return <StatusPill status={pill.status} label={pill.label} compact />;
              }
              return formatStockholmDate(o.createdAt);
            }}
          />
        </section>
      )}

      {editingRowId !== null && !editPriceTouched && editQuote && calculatedPriceText(editQuote, formatStockholmDate) && (
        <FormHint>{calculatedPriceText(editQuote, formatStockholmDate)}</FormHint>
      )}
      {editingRowId !== null && !editPriceTouched && calculatedUnavailableText(editQuote) && (
        <FormNotice>{calculatedUnavailableText(editQuote)}</FormNotice>
      )}

      {rows.length > 0 || entryEnabled ? (
        <Table<SalesOrderRow>
          columns={[
            // The floors are what decide whether the table outgrows the
            // content column, so they are kept as tight as the cell contents
            // allow — the editable cells hold inputs, and an input wider than
            // its track would push the table straight back out. Above the
            // floors the spare width is shared out (Benämning 3fr, the figure
            // columns 1fr each, I tillverkning 1.5fr) so a wide screen
            // spreads the figures over the row instead of piling them up at
            // the right edge. Enhet and Rabatt stay fixed: the unit reads
            // together with the quantity.
            // While a row is being edited the tracks that hold inputs widen
            // (the table then scrolls inside its card) so no input is clipped.
            // The action column is max-content: Ändra and the ⋯ menu on one
            // line, Spara above Avbryt while editing (side by side they
            // outgrew the card at 1400 px and clipped Ändra on the other rows).
            { key: "articleNumber", label: "Artikelnummer", width: "110px" },
            { key: "articleName", label: "Benämning", width: inputsOpen ? "minmax(110px, 3fr)" : "minmax(90px, 3fr)" },
            { key: "quantityOrdered", label: "Beställt", width: shareTrack(inputsOpen ? 90 : 66), align: "right" },
            { key: "unitCode", label: "Enhet", width: inputsOpen ? "84px" : "52px" },
            { key: "quantityDelivered", label: "Levererat", width: shareTrack(66), align: "right" },
            // E3: quantity already in production (non-cancelled linked TOs)
            // plus one line per TO — order number linking to the TO card and
            // its status — so a row that has its TO is obvious at a glance;
            // Skapa TO sits under them. A larger share so the TO number and
            // its pill fit on one line on a wide screen; the floor fits the
            // heading.
            { key: "quantityInProduction", label: "I tillverkning", width: shareTrack(100, 1.5) },
            // Leveransläge: the row's pill (it may break in two lines); the
            // list it opens is drawn under the row (rowDetail), where there
            // is room. Only on an order whose rows are a demand.
            ...(showOutlook ? ([{ key: "deliveryOutlook", label: "Leveransläge", width: shareTrack(120) }] as const) : []),
            { key: "unitPrice", label: "Á-pris", width: shareTrack(inputsOpen ? 100 : 84), align: "right" },
            { key: "discountPercent", label: "Rabatt", width: inputsOpen ? "70px" : "52px", align: "right" },
            // Wide enough for the footer's "69 600,00 SEK" on one line.
            { key: "lineAmount", label: "Belopp", width: shareTrack(96), align: "right" },
            ...(rowsEditable || canReclaim
              ? ([{ key: "id", label: "", width: "max-content", align: "right" }] as const)
              : []),
          ]}
          rows={rows}
          rowDetail={showOutlook ? (row) => deliveryOutlookDetail(deliveryOutlook, row) : undefined}
          entryRow={entryEnabled ? { cells: entry.cells, span: entry.span } : undefined}
          // The totals box under the table carries Netto/Moms/Totalt; the
          // table's own sum only when there is no VAT summary.
          footer={vatSummary ? undefined : { unitPrice: "Summa", lineAmount: `${formatMoney(total)} ${order.currency}` }}
          renderCell={(row, key) => {
            switch (key) {
              case "articleNumber":
                return (
                  <>
                    <ArticleLink articleId={row.articleId}>{row.articleNumber}</ArticleLink>
                    <ArticleOverviewButton articleId={row.articleId} articleNumber={row.articleNumber} />
                  </>
                );
              case "articleName":
                return (
                  <>
                    {row.articleName}
                    <ConfigurationLines configuration={row.configuration} />
                    {/* Ställkostnad: the charge row says which article row it belongs to
                        (nothing if that row is gone). */}
                    {row.setupForRowId &&
                      (() => {
                        const owner = rows.find((r) => r.id === row.setupForRowId);
                        return owner ? (
                          <div style={{ color: "var(--color-text-muted)", fontSize: 12, marginTop: 2 }}>
                            Ställkostnad för {owner.articleNumber}
                          </div>
                        ) : null;
                      })()}
                    {/* The row's own dates — only shown when they differ from
                        the order's (otherwise the row follows the header). */}
                    {editingRowId !== row.id &&
                      row.requestedDeliveryDate &&
                      row.requestedDeliveryDate !== order.requestedDeliveryDate && (
                        <div style={{ color: "var(--color-text-muted)", fontSize: 12, marginTop: 2 }}>
                          Önskat leveransdatum {row.requestedDeliveryDate}
                        </div>
                      )}
                    {editingRowId !== row.id &&
                      row.expectedDeliveryDate &&
                      row.expectedDeliveryDate !== order.expectedDeliveryDate && (
                        <div style={{ color: "var(--color-text-muted)", fontSize: 12, marginTop: 2 }}>
                          Leveransdatum {row.expectedDeliveryDate}
                        </div>
                      )}
                    {editingRowId === row.id && (
                      <div style={{ marginTop: 4, display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <label htmlFor={`requestedDate-${row.id}`} style={{ fontSize: 12, color: "var(--color-text-muted)" }}>
                          Önskat leveransdatum
                        </label>
                        <DateInput
                          id={`requestedDate-${row.id}`}
                          size="sm"
                          value={editRequestedDate}
                          onValueChange={(value) => {
                            setEditRequestedDate(value);
                            if (editDeliveryFollows) setEditDeliveryDate(rowFollowedDeliveryDate(value, order.requestedDeliveryDate));
                          }}
                        />
                      </div>
                    )}
                    {editingRowId === row.id && (
                      <div style={{ marginTop: 4, display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <label htmlFor={`deliveryDate-${row.id}`} style={{ fontSize: 12, color: "var(--color-text-muted)" }}>
                          Leveransdatum
                        </label>
                        <DateInput
                          id={`deliveryDate-${row.id}`}
                          size="sm"
                          value={editDeliveryDate}
                          onValueChange={(value) => {
                            setEditDeliveryDate(value);
                            setEditDeliveryFollows(false);
                          }}
                        />
                        <span style={{ fontSize: 12, color: "var(--color-text-muted)" }}>
                          Tomt = som ordern{order.expectedDeliveryDate ? ` (${order.expectedDeliveryDate})` : ""}
                        </span>
                      </div>
                    )}
                  </>
                );
              case "quantityOrdered":
                // Quantities/prices display in the row's unit — stored values
                // are always in the article's base unit.
                return editingRowId === row.id ? (
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    size="sm"
                    value={editQuantity}
                    onChange={(e) => setEditQuantity(e.target.value)}
                    autoFocus
                  />
                ) : (
                  toUnitQuantity(Number(row.quantityOrdered), row.unitFactor)
                );
              case "unitCode":
                return editingRowId === row.id ? (
                  <UnitSelect id={`rowUnit-${row.id}`} options={editUnitOptions} value={editUnitId} onChange={switchEditUnit} />
                ) : (
                  row.unitCode
                );
              case "quantityDelivered":
                return toUnitQuantity(Number(row.quantityDelivered), row.unitFactor);
              case "deliveryOutlook":
                return <DeliveryOutlookCell state={deliveryOutlook} row={row} />;
              case "quantityInProduction": {
                const createMo = offersCreateMo(row);
                if (row.manufacturingOrders.length === 0 && !createMo) return null;
                return (
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2 }}>
                    {row.manufacturingOrders.length > 0 && <span>{toUnitQuantity(row.quantityInProduction, row.unitFactor)}</span>}
                    {row.manufacturingOrders.map((mo) => {
                      const moPill = MANUFACTURING_ORDER_STATUS_PILL[mo.status as ManufacturingOrderStatus];
                      return (
                        <span key={mo.id} style={{ display: "inline-flex", alignItems: "center", gap: 4, flexWrap: "wrap", marginTop: 2 }}>
                          <GatedLink href={`/tillverkning/ordrar/${mo.id}`}>{mo.orderNumber}</GatedLink>
                          {moPill && <StatusPill status={moPill.status} label={moPill.label} compact />}
                        </span>
                      );
                    })}
                    {createMo && (
                      <Button
                        type="button"
                        size="small"
                        variant="secondary"
                        style={row.manufacturingOrders.length > 0 ? { marginTop: 4 } : undefined}
                        onClick={() => openCreateMo(row)}
                      >
                        {/* Once the row has a TO the button only offers the
                            rest; a fully covered row has no button at all
                            (an extra TO goes via + Ny tillverkningsorder). */}
                        {row.manufacturingOrders.length === 0
                          ? "Skapa TO"
                          : `Skapa TO för resten (${toUnitQuantity(moRemaining(row), row.unitFactor)} ${row.unitCode})`}
                      </Button>
                    )}
                  </div>
                );
              }
              case "unitPrice":
                return editingRowId === row.id ? (
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    size="sm"
                    value={editPrice}
                    onChange={(e) => {
                      setEditPrice(e.target.value);
                      setEditPriceTouched(true);
                    }}
                  />
                ) : row.calculatedPrice ? (
                  <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", gap: 2 }}>
                    {`${formatUnitPrice(toUnitPrice(Number(row.unitPrice), row.unitFactor))} ${order.currency}`}
                    <StatusPill status="done" label="Kalkylpris" compact />
                  </span>
                ) : (
                  `${formatUnitPrice(toUnitPrice(Number(row.unitPrice), row.unitFactor))} ${order.currency}`
                );
              case "discountPercent":
                return editingRowId === row.id ? (
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    size="xs"
                    value={editDiscountPercent}
                    onChange={(e) => {
                      setEditDiscountPercent(e.target.value);
                      setEditPriceTouched(true);
                    }}
                  />
                ) : Number(row.discountPercent) > 0 ? (
                  `${Number(row.discountPercent).toLocaleString("sv-SE")} %`
                ) : (
                  ""
                );
              case "lineAmount":
                return formatMoney(
                  Number(row.quantityOrdered) * Number(row.unitPrice) * (1 - Number(row.discountPercent) / 100)
                );
              case "id":
                if (!rowsEditable) return <RowDeviationLink label="Reklamera" params={reclaimParams(row)} />;
                return editingRowId === row.id ? (
                  <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
                    <Button type="button" size="small" variant="primary" disabled={rowPending} onClick={() => saveRow(row)}>
                      Spara
                    </Button>
                    <Button type="button" size="small" variant="ghost" onClick={() => { setEditingRowId(null); setEditStart(null); setRowError(null); }}>
                      Avbryt
                    </Button>
                  </span>
                ) : (
                  <span style={{ display: "inline-flex", gap: 4, alignItems: "center", justifyContent: "flex-end" }}>
                    <Button type="button" size="small" variant="ghost" onClick={() => void startEditRow(row)}>
                      Ändra
                    </Button>
                    <RowMenu
                      label={`Fler åtgärder för ${row.articleNumber}`}
                      items={[
                        // Ändra konfiguration: not once the row is delivered
                        // or has a TO (the server refuses the same).
                        Boolean(row.configuration || row.variantTemplateArticleId) &&
                          Number(row.quantityDelivered) === 0 &&
                          row.manufacturingOrders.length === 0 && {
                            label: "Ändra konfiguration",
                            onSelect: () => openReconfigure(row),
                          },
                        canReclaim && { label: "Reklamera", href: newDeviationHref(reclaimParams(row)) },
                        Number(row.quantityDelivered) === 0 && {
                          label: "Ta bort",
                          danger: true,
                          disabled: rowPending,
                          onSelect: () => removeRow(row),
                        },
                      ]}
                    />
                  </span>
                );
              default:
                // E3 added non-primitive row fields (manufacturingOrders); the
                // default fallback is only ever reached for plain string
                // columns (articleNumber/articleName), so String() keeps
                // those unchanged while widening the switch's return type to
                // something ReactNode-compatible.
                return String(row[key as keyof SalesOrderRow] ?? "");
            }
          }}
        />
      ) : (
        <p>Inga rader tillagda än.</p>
      )}
      {/* Under the table, next to the rows' Spara and ⋯ → Ta bort — above it
          the error sat 40 rows away (webbgranskningen 2026-11-11). */}
      <FormError>{rowError}</FormError>
      <FormError>{entry.error}</FormError>
      {entryAlready && <FormNotice>{entryAlready}</FormNotice>}
      {entry.article && !entry.priceTouched && entry.quote && calculatedPriceText(entry.quote, formatStockholmDate) && (
        <FormHint>{calculatedPriceText(entry.quote, formatStockholmDate)}</FormHint>
      )}
      {entry.article && !entry.priceTouched && calculatedUnavailableText(entry.quote) && (
        <FormNotice>{calculatedUnavailableText(entry.quote)}</FormNotice>
      )}

      {/* Moms på offert och kundorder: the summary the quote/order
          confirmation prints and the invoice will carry — per rate + momskod,
          in the order's currency. A code without Swedish VAT (EU, export,
          omvänd betalningsskyldighet, momsfritt) says why there is none. */}
      {rows.length > 0 && vatSummary && (
        <DocumentTotals
          currency={order.currency}
          lines={[
            { key: "net", label: "Netto", amount: vatSummary.totalExclVat },
            ...vatSummary.lines.map((line) => ({
              key: `${line.rate}|${line.code}`,
              label: `Moms ${line.rate.toLocaleString("sv-SE")} %`,
              amount: line.vatAmount,
            })),
            { key: "total", label: "Totalt", amount: vatSummary.totalInclVat, total: true },
          ]}
          notes={vatSummary.lines
            .filter((line) => line.rate === 0)
            .map((line) => (
              <FormHint key={line.code}>
                Momskod {line.code} · {line.name} — ingen svensk moms debiteras.
              </FormHint>
            ))}
        />
      )}

      {rows.length > 0 && foreign && (
        <FormHint>
          Ordervärde i SEK: {formatMoney(toSek(total, orderRate))} kr (kurs {formatRate(order.exchangeRate)}). Priserna står
          i {order.currency}; rapporterna räknar om dem till SEK med orderns kurs.
        </FormHint>
      )}

      {rows.length > 0 && (
        <FormHint>
          {orderMargin.contribution === null
            ? "Täckningsbidrag — ingen av raderna har en sparad förkalkyl att mäta mot."
            : `Täckningsbidrag ${formatMoney(orderMargin.contribution)} SEK${foreign ? " (räknat med orderns kurs)" : ""}${
                orderMargin.marginPercent === null
                  ? ""
                  : ` · täckningsgrad ${orderMargin.marginPercent.toLocaleString("sv-SE", { maximumFractionDigits: 1 })} %`
              }${
                // Named rather than folded in: the figure covers only the rows
                // it has a cost for, and saying so is the difference between a
                // margin and an overstated one.
                orderMargin.linesWithoutCost > 0
                  ? ` (${orderMargin.linesWithoutCost} ${orderMargin.linesWithoutCost === 1 ? "rad saknar" : "rader saknar"} förkalkyl och ingår inte)`
                  : ""
              }${
                // Konfigurator 4c: a configured row is measured against the
                // förkalkyl of its own configuration, not the template's.
                configuredCostDates.length > 0
                  ? ` Förkalkyl för konfigurationen, ${configuredCostDates.join(", ")}.`
                  : ""
              }${
                configuredWithoutCost > 0
                  ? ` Förkalkyl saknas för konfigurationen på ${configuredWithoutCost} ${configuredWithoutCost === 1 ? "rad" : "rader"}.`
                  : ""
              }`}
        </FormHint>
      )}

      <ConfigureModal
        open={reconfigure !== null}
        openKey={configureKey}
        template={reconfigure?.template ?? null}
        customerId={order.customerId}
        showPrice
        currency={order.currency}
        exchangeRate={orderRate}
        quantity={reconfigure ? Number(reconfigure.row.quantityOrdered) : 1}
        initialSelection={reconfigure?.initial}
        title="Ändra konfiguration"
        notice={reconfigure?.notice}
        onConfigured={saveReconfigure}
        onCancel={() => setReconfigure(null)}
      />


      {freight?.freightProduct && (
        <FormHint>
          Fraktprodukt: {freight.freightProduct.carrierName} · {freight.freightProduct.productName}
          {freight.carrierPrice !== null ? ` (offererat ${formatSek(freight.carrierPrice)})` : ""}
        </FormHint>
      )}
              </>
            ),
          },
          ...tabs,
        ]}
      />

      <SupplyDialog open={supplyOpen} onClose={() => setSupplyOpen(false)} salesOrderId={order.id} onCreated={() => router.refresh()} />
      <SalesFollowUpDialog
        target={followUpTarget}
        onClose={() => setFollowUpTarget(null)}
        onDone={() => {
          setFollowUpTarget(null);
          router.refresh();
        }}
      />
      {canCreateMo && (
        <>
          <RowChangeFollowUpDialog
            target={rowChange}
            onClose={() => setRowChange(null)}
            onReplan={setReplanTarget}
            onChanged={() => router.refresh()}
          />
          <ReplanStructureDialog target={replanTarget} onClose={() => setReplanTarget(null)} onChanged={() => router.refresh()} />
        </>
      )}

      <DeliveryTimeCheckDialog
        open={dtcOpen}
        onClose={() => setDtcOpen(false)}
        request={{ salesOrderId: order.id }}
        withCustomer
        onUseDate={useCheckedDate}
        useDateBusy={dtcBusy}
        useDateError={dtcError}
        onApplied={() => router.refresh()}
        canCreateOrders={order.status === "confirmed" || order.status === "in_production"}
        rowsWithOwnDate={rows.filter((r) => r.expectedDeliveryDate).length}
      />

      <FreightQuoteDialog
        orderId={order.id}
        currency={order.currency}
        exchangeRate={order.exchangeRate}
        open={freightOpen}
        onClose={() => setFreightOpen(false)}
        onAdded={() => {
          router.refresh();
          reloadFreight();
        }}
      />

      <Modal open={modal === "changeCustomer"} onClose={() => setModal(null)} title="Byt kund">
        {modal === "changeCustomer" && (
          <ChangeCustomerDialog
            order={order}
            onCancel={() => setModal(null)}
            onDone={(change) => {
              setCustomerChange(change);
              refresh();
            }}
          />
        )}
      </Modal>

      <Modal open={modal === "lose"} onClose={() => setModal(null)} title="Markera offerten som förlorad">
        {modal === "lose" && <LoseQuoteForm orderId={order.id} onDone={refresh} onCancel={() => setModal(null)} />}
      </Modal>

      <Modal open={modal === "addRow"} onClose={() => setModal(null)} title="Lägg till rad">
        <AddRowForm
          initialArticle={addRowInitial.article}
          initialQuantity={addRowInitial.quantity}
          orderId={order.id}
          customerId={order.customerId}
          currency={order.currency}
          exchangeRate={orderRate}
          revision={order.revision}
          orderDeliveryDate={order.expectedDeliveryDate}
          orderRequestedDate={order.requestedDeliveryDate}
          existingRows={rows}
          documentWord={salesDocumentKind(order) === "quote" ? "offerten" : "ordern"}
          onDone={refresh}
          onCancel={() => setModal(null)}
        />
      </Modal>

      <Modal open={modal === "deliver"} onClose={() => setModal(null)} title="Leverera">
        <DeliverGoodsForm
          orderId={order.id}
          rows={deliverable}
          locations={locations}
          onDone={refresh}
          onCancel={() => setModal(null)}
        />
      </Modal>

      <Modal open={modal === "createMo"} onClose={() => setModal(null)} title="Skapa tillverkningsorder">
        {moRow && (
          <CreateMoForm orderId={order.id} row={moRow} onCancel={() => setModal(null)} onOpenedInTab={() => setModal(null)} />
        )}
      </Modal>
    </div>
  );
}

// --- Förlorad: the loss dialog (Orsak is required, Kommentar optional) ---

function LoseQuoteForm({ orderId, onDone, onCancel }: { orderId: string; onDone: () => void; onCancel: () => void }) {
  const [reasons, setReasons] = useState<{ id: string; code: string; name: string }[] | null>(null);
  const [reasonId, setReasonId] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    apiFetch<{ id: string; code: string; name: string; active: boolean }[]>("/api/v1/quote-loss-reasons")
      .then((all) => setReasons(all.filter((r) => r.active)))
      .catch((err) => {
        setReasons([]);
        setError(apiErrorMessage(err, "Kunde inte hämta förlustorsakerna"));
      });
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      await apiFetch(`/api/v1/sales-orders/${orderId}/lose`, {
        method: "POST",
        body: JSON.stringify({ lossReasonId: reasonId, lossNote: note.trim() || null }),
      });
      onDone();
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte markera offerten som förlorad"));
      setPending(false);
    }
  }

  return (
    <Form onSubmit={submit}>
      <FormError>{error}</FormError>
      <Field label="Orsak" htmlFor="lossReason">
        <Select id="lossReason" required value={reasonId} onChange={(e) => setReasonId(e.target.value)}>
          <option value="">— Välj —</option>
          {(reasons ?? []).map((r) => (
            <option key={r.id} value={r.id}>
              {r.code} · {r.name}
            </option>
          ))}
        </Select>
      </Field>
      {reasons !== null && reasons.length === 0 && !error && (
        <FormHint>Det finns inga aktiva förlustorsaker — lägg till en under Grunddata.</FormHint>
      )}
      <Field label="Kommentar (valfritt)" htmlFor="lossNote">
        <textarea
          id="lossNote"
          rows={3}
          maxLength={1000}
          className={fieldStyles.input}
          style={{ resize: "vertical", fontFamily: "inherit" }}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
      <FormActions>
        <Button type="button" variant="secondary" onClick={onCancel} disabled={pending}>
          Avbryt
        </Button>
        <Button type="submit" variant="primary" disabled={pending || !reasonId}>
          {pending ? "Sparar…" : "Markera som förlorad"}
        </Button>
      </FormActions>
    </Form>
  );
}

// Kundens förfrågan / Kundens ordernummer in the header view: a quote shows
// the inquiry it answers (and an order number only when an older quote has
// one), an order its PO number (and the inquiry only when it has one).
function customerNumberFields(order: SalesOrder) {
  const inquiry = { label: "Kundens förfrågan", value: order.customerInquiryNumber };
  const orderNumber = { label: "Kundens ordernummer", value: order.customerOrderNumber };
  if (salesDocumentKind(order) === "quote") return order.customerOrderNumber ? [inquiry, orderNumber] : [inquiry];
  return order.customerInquiryNumber ? [orderNumber, inquiry] : [orderNumber];
}

// --- Order header (kundens ordernummer/förfrågan/referens/leveransadress/villkor) ---
// One PATCH /sales-orders/:id covers the whole header including the three
// terms, so the card asks about a new revision exactly once. Leveransdatum
// and anteckning are set when the quote is created and stay read-only —
// Leveransdatum changes through Leveranstidskontrollen (Använd X) or by
// following a new Önskat leveransdatum (etapp 3).

// The placeholder of a markup field: the customer's own value, else "Ärvs".
function markupPlaceholder(customerValue: string | null | undefined): string {
  return customerValue == null ? "Ärvs" : `${Number(customerValue).toLocaleString("sv-SE", { maximumFractionDigits: 2 })} (kunden)`;
}

// The confirmation before a save that reprices rows the price chain priced.
// The plan's prices are per base unit; each row shows its own unit.
function confirmRepricing(plan: MarkupRepricingPlan, rows: SalesOrderRow[]): Promise<boolean> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  return confirmDialog(
    repricingMessage(plan, { priceOf: (rowId, price) => toUnitPrice(price, byId.get(rowId)?.unitFactor ?? null) }),
    { confirmLabel: "Räkna om och spara" }
  );
}

function SalesHeaderEditor({
  order,
  rowCount,
  rows,
  deliveryAddresses,
  registers,
  onDone,
  onReload,
  onReset,
  onDeliveryDateChanged,
}: {
  order: SalesOrder;
  rowCount: number;
  rows: SalesOrderRow[];
  onReload: () => void;
  deliveryAddresses: CustomerDeliveryAddress[];
  registers: TermsRegisters;
  onDone: () => void;
  onReset: () => void;
  onDeliveryDateChanged: () => void;
}) {
  // Önskat leveransdatum (etapp 3): the customer's wish, editable here.
  // Leveransdatum stays the check's (read-only) but follows a new wish when
  // it followed the old one, and is otherwise offered to follow (a question).
  const [requestedDate, setRequestedDate] = useState(order.requestedDeliveryDate ?? "");
  const [customerOrderNumber, setCustomerOrderNumber] = useState(order.customerOrderNumber ?? "");
  const [customerInquiryNumber, setCustomerInquiryNumber] = useState(order.customerInquiryNumber ?? "");
  // Fakturakund: the customer the order is invoiced to; empty = the orderer.
  const [invoiceCustomer, setInvoiceCustomer] = useState<CustomerRef | null>(order.invoiceCustomer ?? null);
  // A quote edits Kundens förfrågan; Kundens ordernummer only when an older
  // quote already has one (so it can be corrected or cleared). An order
  // edits both.
  const isQuote = salesDocumentKind(order) === "quote";
  const showOrderNumber = !isQuote || Boolean(order.customerOrderNumber);
  const [customerReference, setCustomerReference] = useState(order.customerReference ?? "");
  const dims = useDimensions();
  const [costCenterId, setCostCenterId] = useState(order.costCenterId ?? order.costCenter?.id ?? "");
  const [projectId, setProjectId] = useState(order.projectId ?? order.project?.id ?? "");
  const [deliveryAddressId, setDeliveryAddressId] = useState(order.deliveryAddressId ?? "");
  const [newDeliveryAddress, setNewDeliveryAddress] = useState<DeliveryAddressDraft>(emptyDeliveryAddressDraft());
  // The order's engångsadress is not in the customer's list — offered as its
  // own choice so saving the header keeps it.
  const oneOff =
    order.deliveryAddressOneOff && order.deliveryAddressId && order.deliveryAddress
      ? {
          id: order.deliveryAddressId,
          label: order.deliveryAddressLabel ?? "",
          address: order.deliveryAddress,
          postalCode: order.deliveryPostalCode ?? null,
          city: order.deliveryCity ?? null,
        }
      : null;
  const [terms, setTerms] = useState<TermsValue>(termsFrom(order));
  const [quoteValidUntil, setQuoteValidUntil] = useState(order.quoteValidUntil ?? "");
  // Valuta and Kurs: changeable as a quote or a confirmed order (the API
  // refuses it under tillverkning); another currency only while the order has
  // no rows (their prices would stand in the wrong currency).
  const canChangeCurrency = order.status === "quote" || order.status === "ordered" || order.status === "confirmed";
  const [currency, setCurrency] = useState(order.currency);
  const headerCurrency = currency.trim().toUpperCase();
  const headerForeign = /^[A-Z]{3}$/.test(headerCurrency) && headerCurrency !== SEK;
  const headerRate = useOrderRate({
    currency: headerCurrency,
    initial: { currency: order.currency, rate: order.currency === SEK ? "" : String(Number(order.exchangeRate)) },
  });
  // Påslag på offert och order: the order's own markups (Försäljning only).
  const canSetMarkups = useCan()(["forsaljning"]);
  const [generalMarkup, setGeneralMarkup] = useState(order.generalMarkupPercent ? String(Number(order.generalMarkupPercent)) : "");
  const [materialMarkup, setMaterialMarkup] = useState(order.materialMarkupPercent ? String(Number(order.materialMarkupPercent)) : "");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // What the header holds now, compared with what it held when the editor
  // was mounted (or last saved) — the dirty marking and the guard.
  const snapshot = JSON.stringify({
    customerOrderNumber,
    customerInquiryNumber,
    invoiceCustomerId: invoiceCustomer?.id ?? null,
    customerReference,
    costCenterId,
    projectId,
    deliveryAddressId,
    newDeliveryAddress: deliveryAddressId === NEW_DELIVERY_ADDRESS ? newDeliveryAddress : null,
    terms,
    quoteValidUntil,
    currency: headerCurrency,
    rate: headerForeign ? headerRate.rate : "",
    generalMarkup,
    materialMarkup,
    requestedDate,
  });
  const [baseline, setBaseline] = useState(snapshot);
  const dirty = snapshot !== baseline;
  const markupsChanged =
    generalMarkup !== (order.generalMarkupPercent ? String(Number(order.generalMarkupPercent)) : "") ||
    materialMarkup !== (order.materialMarkupPercent ? String(Number(order.materialMarkupPercent)) : "");

  async function save(e: FormEvent) {
    e.preventDefault();
    // Ctrl+S or Enter on an unchanged header: nothing to save.
    if (!dirty || pending) return;
    // Valuta/Kurs: only what changed is sent — a new currency (the API takes
    // today's rate unless one is sent; the shown one is sent) and/or another
    // rate on the same currency.
    const currencyChanged = canChangeCurrency && headerCurrency !== order.currency;
    const newRate = headerForeign ? parseRate(headerRate.rate) : 1;
    if (canChangeCurrency && !/^[A-Z]{3}$/.test(headerCurrency)) {
      setError("Ange valutan som tre bokstäver, t.ex. SEK eller EUR");
      return;
    }
    if (canChangeCurrency && headerForeign && newRate === null) {
      setError(`Ange kursen för ${headerCurrency} — ingen kurs hittades för dagen`);
      return;
    }
    const rateChanged = canChangeCurrency && headerForeign && newRate !== null && newRate !== Number(order.exchangeRate);
    const ratePatch = headerForeign && (currencyChanged || rateChanged) ? { exchangeRate: newRate } : {};
    // The preview plans with the rate this save gives the order, as the PATCH
    // does. A new currency needs an order without rows — nothing to reprice.
    const previewRate = !currencyChanged && rateChanged ? { exchangeRate: newRate } : {};
    // Påslag: only a changed field is sent. When it reprices rows, the user
    // confirms the plan first (Avbryt = nothing is saved).
    const general = parseMarkupField(generalMarkup);
    const material = parseMarkupField(materialMarkup);
    if (canSetMarkups && (Number.isNaN(general) || Number.isNaN(material))) {
      setError("Påslag anges som ett tal mellan 0 och 1000, eller lämnas tomt");
      return;
    }
    const markups = canSetMarkups
      ? changedMarkups(
          { general: order.generalMarkupPercent, material: order.materialMarkupPercent },
          { general, material }
        )
      : {};
    let repriceConfirmed = false;
    setError(null);
    if (Object.keys(markups).length > 0) {
      setPending(true);
      try {
        const plan = await apiFetch<MarkupRepricingPlan>(`/api/v1/sales-orders/${order.id}/markups/preview`, {
          method: "POST",
          body: JSON.stringify({ ...markups, ...previewRate }),
        });
        if (plan.rows.length > 0) {
          if (!(await confirmRepricing(plan, rows))) return;
          repriceConfirmed = true;
        }
      } catch (err) {
        setError(apiErrorMessage(err, "Kunde inte räkna om påslagen"));
        return;
      } finally {
        setPending(false);
      }
    }
    // Fakturakund: sent only when changed. The order's payment term then
    // follows the paying customer — unless the user chose a term in this
    // same save, so an untouched term is left out of the payload.
    const invoiceCustomerChanged = (invoiceCustomer?.id ?? null) !== (order.invoiceCustomerId ?? null);
    const termsSent: Record<string, unknown> = { ...termsPayload(terms) };
    if (invoiceCustomerChanged && (termsSent.paymentTermId ?? null) === (order.paymentTermId ?? null)) delete termsSent.paymentTermId;
    // Önskat leveransdatum: Leveransdatum moves along when it followed the
    // old wish (or was empty); a chosen one only when the user says so.
    const wishChanged = requestedDate !== (order.requestedDeliveryDate ?? "");
    let moveDeliveryDate = false;
    if (wishChanged && requestedDate !== "" && requestedDate !== order.expectedDeliveryDate) {
      moveDeliveryDate =
        deliveryDateFollowsRequested(order) ||
        (await confirmDialog(deliveryDateQuestion(order.expectedDeliveryDate!, requestedDate), { confirmLabel: "Ändra leveransdatum" }));
    }
    const bumpRevision = await askBumpRevision(order.revision);
    setPending(true);
    try {
      const patch = (withConfirm: boolean) =>
        apiFetch(`/api/v1/sales-orders/${order.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          ...(currencyChanged ? { currency: headerCurrency } : {}),
          ...ratePatch,
          ...(showOrderNumber ? { customerOrderNumber: customerOrderNumber.trim() || null } : {}),
          customerInquiryNumber: customerInquiryNumber.trim() || null,
          customerReference: customerReference.trim() || null,
          costCenterId: costCenterId || null,
          projectId: projectId || null,
          ...deliveryAddressPayload(deliveryAddressId, newDeliveryAddress, null),
          ...termsSent,
          ...(invoiceCustomerChanged ? { invoiceCustomerId: invoiceCustomer?.id ?? null } : {}),
          // Giltig t.o.m. only exists on a quote (the API refuses it otherwise).
          ...(order.status === "quote" || order.status === "ordered" ? { quoteValidUntil: quoteValidUntil || null } : {}),
          ...markups,
          ...(wishChanged ? { requestedDeliveryDate: requestedDate || null } : {}),
          ...(moveDeliveryDate ? { expectedDeliveryDate: requestedDate } : {}),
          ...(withConfirm ? { confirmRepricing: true } : {}),
          bumpRevision,
        }),
      });
      try {
        await patch(repriceConfirmed);
      } catch (err) {
        // The rows changed under the preview: show the plan again and retry once confirmed.
        if (err instanceof ApiError && err.code === "markup-repricing-not-confirmed") {
          const plan = (err.body as { repricing?: MarkupRepricingPlan } | undefined)?.repricing;
          if (plan && (await confirmRepricing(plan, rows))) await patch(true);
          else if (plan) return;
          else throw err;
        } else {
          throw err;
        }
      }
      // Saved: the fields are the header now (the card is read again, and
      // the editor is mounted afresh once the new values arrive).
      setBaseline(snapshot);
      onDone();
      if (moveDeliveryDate) onDeliveryDateChanged();
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte spara"));
      // The order moved under the save: read it again so the card is current.
      if (
        err instanceof ApiError &&
        (err.code === "markup-repricing-conflict" || err.code === "sales-order-markups-changed")
      ) {
        onReload();
      }
    } finally {
      setPending(false);
    }
  }

  const inquiryField = (
    <HeaderCell>
      <Field label="Kundens förfrågan" htmlFor="headerCustomerInquiryNumber">
        <Input
          id="headerCustomerInquiryNumber"
          maxLength={50}
          value={customerInquiryNumber}
          onChange={(e) => setCustomerInquiryNumber(e.target.value)}
        />
      </Field>
    </HeaderCell>
  );
  const kind = isQuote ? "offerten" : "ordern";
  // Fler uppgifter opens by itself when one of its fields holds something.
  const moreOpen =
    order.currency !== SEK ||
    order.generalMarkupPercent != null ||
    order.materialMarkupPercent != null ||
    Boolean(order.invoiceCustomerId) ||
    Boolean(order.costCenterId ?? order.costCenter?.id) ||
    Boolean(order.projectId ?? order.project?.id);

  return (
    <HeaderEditor
      label={isQuote ? "Offertens huvud" : "Orderhuvud"}
      dirty={dirty}
      pending={pending}
      error={error}
      onSubmit={save}
      onReset={onReset}
      moreOpen={moreOpen}
      more={
        <>
          {canChangeCurrency ? (
            <>
              <HeaderCell
                title={
                  rowCount > 0
                    ? `Valutan kan inte ändras när ${kind} har rader — ta bort raderna först. Kursen kan ändras; raderna behåller sina priser.`
                    : undefined
                }
              >
                <Field label="Valuta" htmlFor="headerCurrency">
                  <CurrencyInput id="headerCurrency" required disabled={rowCount > 0} value={currency} onValueChange={setCurrency} />
                </Field>
              </HeaderCell>
              {headerForeign && (
                <HeaderCell>
                  <OrderRateField
                    id="headerExchangeRate"
                    currency={headerCurrency}
                    orderRate={headerRate}
                    quote={order.status === "quote" || order.status === "ordered"}
                  />
                </HeaderCell>
              )}
            </>
          ) : (
            <HeaderValue
              label={order.currency === SEK ? "Valuta" : "Valuta och kurs"}
              value={order.currency === SEK ? SEK : `1 ${order.currency} = ${formatRate(order.exchangeRate)} kr`}
            />
          )}
          {canSetMarkups && (
            <>
              <HeaderCell title={MARKUP_HINT}>
                <Field label="Generellt påslag (%)" htmlFor="headerGeneralMarkup">
                  <Input
                    id="headerGeneralMarkup"
                    type="number"
                    min="0"
                    max="1000"
                    step="0.01"
                    placeholder={markupPlaceholder(order.customerMarkups?.generalMarkupPercent)}
                    value={generalMarkup}
                    onChange={(e) => setGeneralMarkup(e.target.value)}
                  />
                </Field>
              </HeaderCell>
              <HeaderCell title={MARKUP_HINT}>
                <Field label="Materialpåslag (%)" htmlFor="headerMaterialMarkup">
                  <Input
                    id="headerMaterialMarkup"
                    type="number"
                    min="0"
                    max="1000"
                    step="0.01"
                    placeholder={markupPlaceholder(order.customerMarkups?.materialMarkupPercent)}
                    value={materialMarkup}
                    onChange={(e) => setMaterialMarkup(e.target.value)}
                  />
                </Field>
              </HeaderCell>
              {markupsChanged && <HeaderCell wide hint={MARKUP_HINT}>{null}</HeaderCell>}
            </>
          )}
          <DimensionFields
            idPrefix="header"
            lists={dims}
            costCenterId={costCenterId}
            projectId={projectId}
            onCostCenterChange={setCostCenterId}
            onProjectChange={setProjectId}
            cells
          />
          <HeaderCell
            span
            hint={
              (invoiceCustomer?.id ?? null) !== (order.invoiceCustomerId ?? null)
                ? "Fakturan går till den här kunden i stället för beställaren. Gäller fakturor som skapas från nu; betalningsvillkoret följer fakturakunden om du inte själv ändrar det här."
                : undefined
            }
          >
            <Field label="Fakturakund" htmlFor="headerInvoiceCustomer">
              <SearchPicker<CustomerRef>
                id="headerInvoiceCustomer"
                endpoint="/api/v1/customers"
                value={invoiceCustomer}
                onChange={setInvoiceCustomer}
                excludeId={order.customerId}
                formatLabel={(c) => `${c.customerNumber} — ${c.name}`}
                placeholder="Beställaren — sök kundnummer eller namn…"
                emptyText="Inga kunder matchar sökningen"
              />
            </Field>
          </HeaderCell>
        </>
      }
    >
      <HeaderValue label="Kund" value={order.customerName} href={`/kunder/${order.customerId}`} />
      {order.sourceQuote && (
        <HeaderValue label="Offertnummer" value={order.sourceQuote.quoteNumber} href={`/forsaljning/offerter/${order.sourceQuote.id}`} />
      )}
      {isQuote && inquiryField}
      {showOrderNumber && (
        <HeaderCell>
          <Field label="Kundens ordernummer" htmlFor="headerCustomerOrderNumber">
            <Input
              id="headerCustomerOrderNumber"
              maxLength={50}
              value={customerOrderNumber}
              onChange={(e) => setCustomerOrderNumber(e.target.value)}
            />
          </Field>
        </HeaderCell>
      )}
      {!isQuote && inquiryField}
      <HeaderCell>
        <Field label="Referens" htmlFor="headerCustomerReference">
          <Input
            id="headerCustomerReference"
            maxLength={100}
            value={customerReference}
            onChange={(e) => setCustomerReference(e.target.value)}
          />
        </Field>
      </HeaderCell>
      <HeaderCell>
        <Field label="Önskat leveransdatum" htmlFor="headerRequestedDeliveryDate">
          <DateInput id="headerRequestedDeliveryDate" value={requestedDate} onValueChange={setRequestedDate} />
        </Field>
      </HeaderCell>
      <HeaderValue label="Leveransdatum" value={order.expectedDeliveryDate} />
      {(order.status === "quote" || order.status === "ordered") && (
        <HeaderCell hint={isQuoteExpired(order.status, quoteValidUntil || null) ? <QuoteExpiredBadge /> : undefined}>
          <Field label="Giltig t.o.m." htmlFor="headerQuoteValidUntil">
            <DateInput
              id="headerQuoteValidUntil"
              value={quoteValidUntil}
              onValueChange={setQuoteValidUntil}
            />
          </Field>
        </HeaderCell>
      )}

      <TermsFields registers={registers} value={terms} onChange={setTerms} cells />









      <HeaderCell wide>
        <DeliveryAddressChoice
          idPrefix="header"
          addresses={deliveryAddresses}
          oneOff={oneOff}
          value={deliveryAddressId}
          onChange={setDeliveryAddressId}
          draft={newDeliveryAddress}
          onDraftChange={setNewDeliveryAddress}
        />
      </HeaderCell>

      {order.note && <HeaderValue label="Notering" value={order.note} wide />}
    </HeaderEditor>
  );
}

const MARKUP_HINT =
  "Tomt = kundens påslag, annars varugruppens eller företagets. Ett ändrat påslag räknar om à-priset på rader som prissatts av priskedjan, även rader med artikelns försäljningspris; handskrivna priser och levererade eller fakturerade rader ändras inte.";

// The header fields the editor starts from: a save (once the card is read
// again), Byt kund or another tab's change gives the editor these values
// afresh; anything else leaves typed changes alone — a new row (it bumps the
// revision) and a status change too (Starta tillverkning, a delivery): the
// fields follow the status from the props, the typed values stay.
function headerSignature(order: SalesOrder): string {
  return JSON.stringify([
    order.customerId,
    order.customerOrderNumber,
    order.customerInquiryNumber,
    order.invoiceCustomerId,
    order.customerReference,
    order.costCenterId ?? order.costCenter?.id,
    order.projectId ?? order.project?.id,
    order.deliveryAddressId,
    order.deliveryTermId,
    order.paymentTermId,
    order.carrierId,
    order.quoteValidUntil,
    order.currency,
    order.exchangeRate,
    order.generalMarkupPercent,
    order.materialMarkupPercent,
    order.requestedDeliveryDate,
  ]);
}

// --- Add row ---

function AddRowForm({
  initialArticle = null,
  initialQuantity = "1",
  orderId,
  customerId,
  currency,
  exchangeRate,
  revision,
  orderDeliveryDate,
  orderRequestedDate,
  existingRows,
  documentWord,
  onDone,
  onCancel,
}: {
  // From + Ny rad in the table: the article (a configurable one opens
  // Konfigurera at once) and the quantity typed there.
  initialArticle?: Article | null;
  initialQuantity?: string;
  orderId: string;
  customerId: string;
  // Valuta: the order's currency and rate — the row is priced in it.
  currency: string;
  exchangeRate: number;
  revision: number;
  orderDeliveryDate: string | null;
  orderRequestedDate: string | null;
  existingRows: SalesOrderRow[];
  documentWord: "offerten" | "ordern";
  onDone: () => void;
  onCancel: () => void;
}) {
  const router = useRouter();
  const [article, setArticle] = useState<Article | null>(null);
  const alreadyOnDocument = alreadyOnDocumentText(existingRows, article?.id, documentWord);
  const [quantity, setQuantity] = useState(initialQuantity);
  const [unitPrice, setUnitPrice] = useState("0");
  const [discountPercent, setDiscountPercent] = useState("0");
  const [unitId, setUnitId] = useState(""); // "" = the article's base unit
  const [deliveryDate, setDeliveryDate] = useState(""); // "" = the order's
  // Önskat leveransdatum ("" = the order's); Leveransdatum follows it until typed.
  const [requestedDate, setRequestedDate] = useState("");
  const [deliveryTouched, setDeliveryTouched] = useState(false);
  // C3: set once the operator types in the price/discount field themselves —
  // the price-chain prefill below never overwrites a touched field
  // ("manuellt vinner"). Reset when the article changes.
  const [priceTouched, setPriceTouched] = useState(false);
  // The latest price-quote answer that filled the fields (Kalkylpris source, text, warning).
  const [quote, setQuote] = useState<PriceQuote | null>(null);
  // A price suggestion is on its way: Lägg till rad waits for it, or the row
  // went in with the field's old value as a handwritten price.
  const [quoting, setQuoting] = useState(false);
  const [configureTemplate, setConfigureTemplate] = useState<Article | null>(null);
  const [configureKey, setConfigureKey] = useState(0);
  const [variantInfo, setVariantInfo] = useState<{ articleNumber: string; created: boolean } | null>(null);
  // Beställningsvara (to_order): the template stays the row's article and the choices travel with the row.
  const [rowConfiguration, setRowConfiguration] = useState<RowConfigurationDraft | null>(null);
  const [configureMode, setConfigureMode] = useState<"variants" | "to_order">("variants");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const unitOptions = useUnitOptions(article);
  const currentFactor = unitOptions.find((o) => o.value === unitId)?.factor ?? 1;
  const unitCode = unitOptions.find((o) => o.value === unitId)?.code;
  const requestSeq = useRef(0);
  // The configured row's evaluation the ConfigureModal delivered (see handleConfigured).
  const modalEvaluatedKey = useRef<string | null>(null);
  // The touched flag as it is when a prefill response LANDS — the effect's
  // closure holds it as it was when the request left, so a price typed while
  // the request was in flight would otherwise be overwritten ("manuellt vinner").
  const priceTouchedNow = useRef(priceTouched);
  priceTouchedNow.current = priceTouched;

  // Picking an article pre-selects its sales unit; switching unit
  // re-expresses the entered quantity and price (500 kg ⇄ 100 st).
  // An untouched price and rabatt start over for the next article — the
  // previous article's price stood in the fields and, when the new article
  // has no price in the chain, was saved as a handwritten price on it
  // (webbgranskningen 2026-11-11).
  function resetUntouchedPrice() {
    if (priceTouchedNow.current) return;
    setUnitPrice("0");
    setDiscountPercent("0");
  }

  function handleArticleChange(next: Article | null) {
    setVariantInfo(null);
    setRowConfiguration(null);
    setQuote(null);
    resetUntouchedPrice();
    if (next?.configuratorMode === "variants" || next?.configuratorMode === "to_order") {
      // variants: Konfigurera hands back the variant article; to_order: the template stays and the choices go on the row.
      setArticle(next.configuratorMode === "to_order" ? next : null);
      setUnitId(next.salesUnitId ?? "");
      setPriceTouched(false);
      setConfigureMode(next.configuratorMode);
      setConfigureTemplate(next);
      setConfigureKey((k) => k + 1);
      return;
    }
    setArticle(next);
    setUnitId(next?.salesUnitId ?? "");
    setPriceTouched(false);
  }

  // The article chosen in the table's + Ny rad, picked as if chosen here.
  useEffect(() => {
    if (initialArticle) handleArticleChange(initialArticle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleConfigured(draft: RowConfigurationDraft) {
    // The dialog has just evaluated these choices at this quantity — the
    // re-evaluation below needn't ask again.
    modalEvaluatedKey.current = configuredEvaluationKey(draft.selection, customerId, baseQuantity ?? 1, currency, exchangeRate);
    setConfigureTemplate(null);
    setRowConfiguration(draft);
    setQuote(null);
    if (!priceTouched && draft.evaluation.price.unitPrice !== null) {
      setUnitPrice(String(toUnitPrice(draft.evaluation.price.unitPrice, currentFactor)));
      setDiscountPercent(String(draft.evaluation.price.discountPercent));
    }
  }

  function handleResolved({ article: variant, created }: ResolveVariantResult) {
    setConfigureTemplate(null);
    resetUntouchedPrice();
    setArticle(variant);
    setUnitId(variant.salesUnitId ?? "");
    setPriceTouched(false); // the price-quote effect now prices the variant through its chain
    setVariantInfo({ articleNumber: variant.articleNumber, created });
  }

  function handleUnitChange(option: UnitOption) {
    setQuantity((q) => convertQuantityInput(q, currentFactor, option.factor));
    setUnitPrice((p) => convertPriceInput(p, currentFactor, option.factor));
    setUnitId(option.value);
  }

  // C3 price/discount prefill: whenever the article or the (unit-invariant)
  // base quantity changes, and the operator hasn't touched price/discount
  // themselves, ask the price chain and fill both fields. Race-guarded with
  // a request-sequence counter (same pattern as SearchPicker's debounced
  // search) so a stale response from an earlier edit can't clobber a later
  // one; price: null (no chain match) leaves the fields untouched, no error.
  const articleId = article?.id ?? null;
  const enteredQuantity = Number(quantity);
  const baseQuantity =
    Number.isFinite(enteredQuantity) && enteredQuantity > 0 ? toBaseQuantity(enteredQuantity, currentFactor) : null;

  // A configured row's cost is its own derived structure's, at the row's quantity.
  const templateSelfCost = useArticleSelfCost(rowConfiguration ? null : articleId);
  const configuredSelfCost = useConfiguredSelfCost(
    rowConfiguration ? articleId : null,
    (rowConfiguration?.selection as Record<string, unknown> | undefined) ?? null,
    baseQuantity
  );
  const selfCostPerUnit = rowConfiguration ? configuredSelfCost : templateSelfCost;

  useEffect(() => {
    if (priceTouched || !articleId || baseQuantity === null || rowConfiguration) {
      setQuoting(false);
      return;
    }
    const seq = ++requestSeq.current;
    setQuoting(true);
    apiFetch<PriceQuote>(
      // Valuta: salesOrderId — the order's own currency and rate decide.
      priceQuotePath({ customerId, articleId, quantity: baseQuantity, salesOrderId: orderId })
    )
      .then((answer) => {
        if (seq !== requestSeq.current || priceTouchedNow.current) return;
        setQuote(answer);
        if (!answer.price) return;
        setUnitPrice(String(toUnitPrice(answer.price.unitPrice, currentFactor)));
        setDiscountPercent(String(answer.price.discountPercent));
      })
      .catch(() => {
        // Best-effort prefill — silently leave the fields untouched on error.
      })
      .finally(() => {
        if (seq === requestSeq.current) setQuoting(false);
      });
    // currentFactor is a dep too — a unit switch mid-flight must bump seq so
    // a response computed for the OLD factor never lands in a field now
    // displayed in the new unit (toUnitPrice divides by whatever factor is
    // captured in this closure).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [articleId, baseQuantity, customerId, priceTouched, currentFactor, rowConfiguration !== null]);

  // A configured row is priced by the configurator: re-evaluate at the entered quantity (staffel).
  const configuredSelection = rowConfiguration?.selection ?? null;
  useEffect(() => {
    if (!configuredSelection || !articleId || baseQuantity === null) return;
    const key = configuredEvaluationKey(configuredSelection, customerId, baseQuantity, currency, exchangeRate);
    if (modalEvaluatedKey.current === key) {
      modalEvaluatedKey.current = null;
      return;
    }
    modalEvaluatedKey.current = null;
    const seq = ++requestSeq.current;
    apiFetch<ConfiguratorEvaluation>(`/api/v1/configurator/${articleId}/evaluate`, {
      method: "POST",
      body: JSON.stringify({
        selection: configuredSelection,
        customerId,
        quantity: baseQuantity,
        // Valuta: the order's currency (SEK too) and rate.
        currency,
        ...(currency !== SEK ? { exchangeRate } : {}),
      }),
    })
      .then((evaluation) => {
        if (seq !== requestSeq.current) return;
        setRowConfiguration((c) => (c ? { ...c, evaluation } : c));
        if (!priceTouchedNow.current && evaluation.price.unitPrice !== null) {
          setUnitPrice(String(toUnitPrice(evaluation.price.unitPrice, currentFactor)));
          setDiscountPercent(String(evaluation.price.discountPercent));
        }
      })
      .catch(() => {
        // Best-effort, like the price-quote prefill.
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configuredSelection, articleId, baseQuantity, customerId, currentFactor]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!article) {
      setError("Välj en artikel");
      return;
    }
    const bumpRevision = await askBumpRevision(revision);
    setError(null);
    setPending(true);
    try {
      await apiFetch(`/api/v1/sales-orders/${orderId}/rows`, {
        method: "POST",
        body: JSON.stringify({
          articleId: article.id,
          quantity: Number(quantity),
          // Sent explicitly — except an untouched chain suggestion, which
          // the server prices itself so the row gets the chain's origin
          // (and follows the order's markups later).
          ...(omitUnitPriceOnCreate(priceTouched, quote)
            ? {}
            : { unitPrice: Number(unitPrice), discountPercent: Number(discountPercent) }),
          unitId: unitId === "" ? null : unitId,
          ...(deliveryDate ? { expectedDeliveryDate: deliveryDate } : {}),
          ...(requestedDate ? { requestedDeliveryDate: requestedDate } : {}),
          ...(rowConfiguration ? { configuration: { selection: rowConfiguration.selection } } : {}),
          bumpRevision,
        }),
      });
      onDone();
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte lägga till raden"));
      // The order's påslag changed meanwhile — read the order again.
      if (err instanceof ApiError && err.code === "sales-order-markups-changed") router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <Form onSubmit={handleSubmit}>
      <FormError>{error}</FormError>

      <Field label="Artikel" htmlFor="articleId">
        <ArticlePicker orderable configurable id="articleId" value={article} onChange={handleArticleChange} />
      </Field>
      {alreadyOnDocument && <FormNotice>{alreadyOnDocument}</FormNotice>}
      {variantInfo && (
        <FormHint>
          Varianten <strong>{variantInfo.articleNumber}</strong> {variantInfo.created ? "skapades" : "fanns redan"}
        </FormHint>
      )}
      {rowConfiguration && (
        <>
          <ConfigurationLineList lines={rowConfiguration.lines} />
          <Button
            type="button"
            size="small"
            variant="ghost"
            onClick={() => {
              setConfigureKey((k) => k + 1);
              setConfigureTemplate(article);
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
        currency={currency}
        exchangeRate={exchangeRate}
        quantity={baseQuantity ?? 1}
        initialSelection={rowConfiguration?.selection}
        onConfigured={configureMode === "to_order" ? handleConfigured : undefined}
        onResolved={configureMode === "variants" ? handleResolved : undefined}
        onCancel={() => {
          setConfigureTemplate(null);
          if (configureMode === "to_order" && !rowConfiguration) setArticle(null);
        }}
      />

      <FormRow columns={4}>
        <Field label="Antal" htmlFor="quantity">
          <Input id="quantity" type="number" min="0" step="any" size="sm" required value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </Field>
        <Field label="Enhet" htmlFor="rowUnit">
          <UnitSelect id="rowUnit" options={unitOptions} value={unitId} onChange={handleUnitChange} />
        </Field>
        <Field label={unitCode ? `Á-pris (${currencyLabel(currency)}/${unitCode})` : `Á-pris (${currencyLabel(currency)})`} htmlFor="unitPrice">
          <Input
            id="unitPrice"
            type="number"
            min="0"
            step="any"
            size="sm"
            required
            value={unitPrice}
            onChange={(e) => {
              setUnitPrice(e.target.value);
              setPriceTouched(true);
            }}
          />
        </Field>
        <Field label="Rabatt (%)" htmlFor="discountPercent">
          <Input
            id="discountPercent"
            type="number"
            min="0"
            step="any"
            size="xs"
            value={discountPercent}
            onChange={(e) => {
              setDiscountPercent(e.target.value);
              setPriceTouched(true);
            }}
          />
        </Field>
      </FormRow>

      <FormRow>
        <Field label="Önskat leveransdatum (valfritt)" htmlFor="rowRequestedDate">
          <DateInput
            id="rowRequestedDate"
            size="sm"
            value={requestedDate}
            onValueChange={(value) => {
              setRequestedDate(value);
              if (!deliveryTouched) setDeliveryDate(rowFollowedDeliveryDate(value, orderRequestedDate));
            }}
          />
        </Field>
        <Field label="Leveransdatum (valfritt)" htmlFor="rowDeliveryDate">
          <DateInput
            id="rowDeliveryDate"
            size="sm"
            value={deliveryDate}
            onValueChange={(value) => {
              // Emptied while the row has a wish: it follows the wish again.
              const touched = deliveryTouchedAfter(value, requestedDate);
              setDeliveryDate(touched ? value : rowFollowedDeliveryDate(requestedDate, orderRequestedDate));
              setDeliveryTouched(touched);
            }}
          />
        </Field>
      </FormRow>
      <FormHint attached>
        Tomt = samma som ordern
        {orderRequestedDate || orderDeliveryDate
          ? ` (${[orderRequestedDate && `önskat ${orderRequestedDate}`, orderDeliveryDate && `leveransdatum ${orderDeliveryDate}`].filter(Boolean).join(", ")})`
          : ""}
        .
      </FormHint>

      {!priceTouched && calculatedPriceText(quote ?? { price: null }, formatStockholmDate) && (
        <FormHint>{calculatedPriceText(quote ?? { price: null }, formatStockholmDate)}</FormHint>
      )}
      {!priceTouched && calculatedUnavailableText(quote) && <FormNotice>{calculatedUnavailableText(quote)}</FormNotice>}

      {/* Live against the fields, without a server round-trip per keystroke —
          the self cost is fetched once per article. */}
      <FormHint>
        {marginLabel(
          selfCostPerUnit,
          baseQuantity,
          toBasePrice(Number(unitPrice), currentFactor),
          Number(discountPercent),
          exchangeRate
        ) ?? "TB —"}
      </FormHint>

      <FormActions>
        <Button type="submit" variant="primary" disabled={pending || quoting}>
          {pending ? "Lägger till…" : quoting ? "Hämtar pris…" : "Lägg till rad"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Avbryt
        </Button>
      </FormActions>
    </Form>
  );
}

// --- E3: Skapa tillverkningsorder från kundorderraden ---

// What is left of the row to manufacture, in base quantity: ordered minus what
// non-cancelled linked TOs already cover. Rounded so float noise never shows a
// "rest" of 0.0000001.
function moRemaining(row: SalesOrderRow): number {
  return toUnitQuantity(Number(row.quantityOrdered) - row.quantityInProduction, null);
}
// Mirrors NewManufacturingOrderForm's "Antal"-only shape — an MO carries no
// unit of its own, so the field (and the POST body) work directly in the
// row's base quantity, same as quantityOrdered/quantityInProduction already
// do. Antal defaults to what's left of the row (quantityOrdered minus what's
// already covered by non-cancelled linked TOs), clamped at 0 — the server
// only rejects a ≤0 DEFAULT (NothingLeftToManufactureError), an explicit
// quantity is always accepted, so nothing stops the operator from raising it.

function CreateMoForm({
  orderId,
  row,
  onCancel,
  onOpenedInTab,
}: {
  orderId: string;
  row: SalesOrderRow;
  onCancel: () => void;
  // The new TO went to a tab: the order stays, the dialog closes.
  onOpenedInTab: () => void;
}) {
  const router = useRouter();
  // toUnitQuantity(diff, null) is exactly round4(diff) (factor null → ×1) —
  // avoids prefilling a float-noise remainder like "3.1999999999999993".
  const [quantity, setQuantity] = useState(
    String(Math.max(0, moRemaining(row)))
  );
  // Prefilled with the working day before this row's delivery date.
  const [dueDate, setDueDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (Number(quantity) <= 0) {
      setError("Ange ett antal större än 0 — raden är redan täckt av tillverkningsorder.");
      return;
    }
    setPending(true);
    try {
      const mo = await apiFetch<ManufacturingOrder>(`/api/v1/sales-orders/${orderId}/rows/${row.id}/manufacturing-order`, {
        method: "POST",
        body: JSON.stringify({ quantity: Number(quantity), dueDate: dueDate || undefined }),
      });
      stashReleaseWarnings(mo.id, mo.releaseWarnings);
      if (openDocument(`/tillverkning/ordrar/${mo.id}`, (href) => router.push(href), mo.orderNumber)) {
        setPending(false);
        onOpenedInTab();
        router.refresh();
      }
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte skapa tillverkningsordern"));
      setPending(false);
    }
  }

  return (
    <Form onSubmit={handleSubmit}>
      <FormError>{error}</FormError>

      <p>
        {row.articleNumber} — {row.articleName}
      </p>
      <ConfigurationLines configuration={row.configuration} />

      {/* The field works in the article's BASE quantity (see the comment above
          CreateMoForm), so it may only be labelled with unitCode when the row
          was entered in the base unit too — unitFactor null means exactly
          that. On a row entered in a packaging unit (10 KRT of 10 ST) the
          payload carries no base unit code, and labelling the base quantity
          "Antal (KRT)" would invite the operator to divide it down. */}
      <Field label={row.unitCode && row.unitFactor === null ? `Antal (${row.unitCode})` : "Antal"} htmlFor="moQuantity">
        <Input
          id="moQuantity"
          type="number"
          min="0"
          step="any"
          size="sm"
          required
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          autoFocus
        />
      </Field>

      <SuggestedDueDateField
        id="moDueDate"
        articleId={row.articleId}
        salesOrderRowId={row.id}
        quantity={Number(quantity)}
        value={dueDate}
        onChange={setDueDate}
      />

      <FormActions>
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Skapar…" : "Skapa tillverkningsorder"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Avbryt
        </Button>
      </FormActions>
    </Form>
  );
}

// --- Deliver goods (Bekräftad or Under tillverkning) ---

function DeliverGoodsForm({
  orderId,
  rows,
  locations,
  onDone,
  onCancel,
}: {
  orderId: string;
  // Only the rows with something left to deliver.
  rows: SalesOrderRow[];
  locations: StockLocation[];
  onDone: () => void;
  onCancel: () => void;
}) {
  const placeLabels = usePlaceLabels();
  const [rowId, setRowId] = useState(rows[0]?.id ?? "");
  const [locationId, setLocationId] = useState(""); // "" = artikelns lagerplats
  const [quantity, setQuantity] = useState("1");
  // Batch (#8): Automatiskt unless a batch is chosen on a batch-tracked row.
  const [batch, setBatch] = useState(BATCH_AUTO);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // Serienummer (#8 etapp 2): picked in stock, or given at the delivery.
  const serialModes = useSerialModes(rows.map((r) => ({ articleId: r.articleId, tracking: r.articleTracking })));
  const [serialIds, setSerialIds] = useState<string[]>([]);
  const [givenSerials, setGivenSerials] = useState<string[]>([]);
  const { rows: batchRows } = useBatchBalances(
    rows
      .filter((r) => r.articleBatchTracked || isStockSerial(r.articleTracking, serialModes, r.articleId))
      .map((r) => r.articleId)
  );
  // Quantities are entered in the row's unit and converted to the base unit
  // before hitting the deliver endpoint (stock is always base).
  const selectedRow = rows.find((r) => r.id === rowId) ?? rows[0];
  // The rest as shown is exactly the rest (enteredRestQuantity).
  const deliverBase = selectedRow
    ? enteredRestQuantity(Number(quantity), selectedRow.unitFactor, Number(selectedRow.quantityOrdered), Number(selectedRow.quantityDelivered))
    : toBaseQuantity(Number(quantity), null);
  const stockSerial = selectedRow ? isStockSerial(selectedRow.articleTracking, serialModes, selectedRow.articleId) : false;
  const deliverySerial = selectedRow ? isDeliverySerial(selectedRow.articleTracking, serialModes, selectedRow.articleId) : false;
  // Konfigurator 4c: delivering a configured row beyond its finished TOs warns, never blocks.
  const deliveryWarning = selectedRow
    ? configuredDeliveryWarning(selectedRow, deliverBase)
    : null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (deliverySerial && givenSerials.length > 0) {
      const styck = deliverBase;
      if (givenSerials.length !== styck) {
        setError(`Ange ett serienummer per styck — ${givenSerials.length} av ${styck} angivna.`);
        return;
      }
    }
    setPending(true);
    try {
      // Same batch endpoint the utleveransrutinen uses (C2's
      // POST .../deliver), just with a single row — one code path, one
      // delivery-occasion/följesedel record either way.
      const result = await apiFetch<{ assignedSerials?: { rowId: string; serialNumbers: string[] }[] }>(`/api/v1/sales-orders/${orderId}/deliver`, {
        method: "POST",
        body: JSON.stringify({
          locationId:
            locationId ||
            (selectedRow?.articleBatchTracked ? expiredBatchLocationId(batchRows, selectedRow.articleId, batch) : undefined) ||
            undefined,
          rows: [
            {
              rowId,
              quantity: deliverBase,
              ...(selectedRow?.articleBatchTracked ? batchIdField(batch) : {}),
              ...(stockSerial && serialIds.length > 0 ? { serialIds } : {}),
              ...(deliverySerial && givenSerials.length > 0 ? { serialNumbers: givenSerials } : {}),
            },
          ],
        }),
      });
      // The numbers given at the delivery are told once, here and on the följesedel.
      const given = (result.assignedSerials ?? []).flatMap((a) => a.serialNumbers);
      if (given.length > 0) notify({ message: `Serienummer: ${compressSerialNumbers(given)}.` });
      onDone();
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte leverera"));
    } finally {
      setPending(false);
    }
  }

  return (
    <Form onSubmit={handleSubmit}>
      <FormError>{error}</FormError>

      <Field label="Rad" htmlFor="rowId">
        <Select
          id="rowId"
          value={rowId}
          onChange={(e) => {
            setRowId(e.target.value);
            setBatch(BATCH_AUTO);
            setSerialIds([]);
            setGivenSerials([]);
          }}
        >
          {rows.map((r) => (
            <option key={r.id} value={r.id}>
              {r.articleNumber} — {r.articleName} ({toUnitQuantity(Number(r.quantityDelivered), r.unitFactor)}/
              {toUnitQuantity(Number(r.quantityOrdered), r.unitFactor)} {r.unitCode})
            </option>
          ))}
        </Select>
      </Field>

      <FormRow>
        {/* Stock locations are optional — the select only appears when some exist. */}
        {locations.length > 0 && (
          <Field label="Lagerplats" htmlFor="locationId">
            <Select id="locationId" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              <option value="">Automatiskt</option>
              {outflowLocationChoices(locations).map((l) => (
                <option key={l.id} value={l.id}>
                  {placeLabels.place(l.warehouseName, l.name)}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label={selectedRow ? `Antal (${selectedRow.unitCode})` : "Antal"} htmlFor="deliverQuantity">
          <Input
            id="deliverQuantity"
            type="number"
            min="0"
            step="any"
            size="sm"
            required
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        </Field>
      </FormRow>
      {selectedRow?.articleBatchTracked && (
        <Field label="Batch" htmlFor="deliverBatch">
          <BatchSelect
            id="deliverBatch"
            rows={batchRows}
            articleId={selectedRow.articleId}
            locationId={locationId || null}
            value={batch}
            onChange={setBatch}
          />
        </Field>
      )}
      {selectedRow && stockSerial && (
        <Field label="Serienummer" htmlFor="deliverSerials">
          <SerialCellPicker
            ariaLabel="Serienummer"
            rows={batchRows}
            articleId={selectedRow.articleId}
            locationId={locationId || null}
            value={serialIds}
            onChange={(next) => {
              setSerialIds(next);
              // One styck per number: Antal follows the picked numbers.
              if (next.length > 0) setQuantity(String(toUnitQuantity(next.length, selectedRow.unitFactor)));
            }}
          />
        </Field>
      )}
      {selectedRow && deliverySerial && (
        <Field label="Serienummer" htmlFor="deliverSerials">
          <DeliverySerialsField
            ariaLabel="Serienummer"
            articleId={selectedRow.articleId}
            count={serialCountOf(deliverBase)}
            value={givenSerials}
            onChange={setGivenSerials}
          />
        </Field>
      )}
      {locations.length > 0 && <FormHint>Tas från artikelns lagerplats och sedan från andra platser med saldo.</FormHint>}

      {selectedRow && deliveryWarning && <FormNotice>{deliveryWarning}</FormNotice>}

      <FormActions>
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Levererar…" : "Leverera"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Avbryt
        </Button>
      </FormActions>
    </Form>
  );
}
