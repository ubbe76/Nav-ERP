"use client";

import { useRef, useState } from "react";
import { apiFetch } from "../../lib/api";
import { Checkbox, Select } from "../ui/Field";
import { Button } from "../ui/Button";
import { ArticlePicker, type ArticlePickerValue } from "../ui/ArticlePicker";
import {
  EXTRA_DESCRIPTION_DOCUMENTS,
  EXTRA_DESCRIPTION_DOCUMENT_LABELS,
  type DeliveryDayMode,
  type ExtraDescriptionDocument,
  type SystemSettings,
} from "../../lib/types";
import {
  TERMINAL_PRINT_WORK_ORDER_LABELS,
  TERMINAL_PRINT_WORK_ORDER_MODES,
  terminalPrintWorkOrderOf,
  type TerminalPrintWorkOrder,
} from "../../lib/terminalPrint";
import styles from "./SettingsForm.module.css";
import { apiErrorMessage } from "../../lib/errorMessages";

type RestSuggestKey = "restSuggestReceipt" | "restSuggestDelivery" | "restSuggestReport" | "restSuggestStamp";
const REST_SUGGEST_FIELDS: [RestSuggestKey, string][] = [
  ["restSuggestReceipt", "Inleverans"],
  ["restSuggestDelivery", "Utleverans"],
  ["restSuggestReport", "Rapportering"],
  ["restSuggestStamp", "Stämpling"],
];

export function SettingsForm({
  settings,
  setupChargeArticle,
}: {
  settings: SystemSettings;
  // The chosen Ställkostnadsartikel (loaded by the page), null = none.
  setupChargeArticle: ArticlePickerValue | null;
}) {
  const [allowMultipleStamps, setAllowMultipleStamps] = useState(settings.allowMultipleStamps);
  const [timeKindSplit, setTimeKindSplit] = useState(settings.timeKindSplit ?? false);
  const [terminalPinRequired, setTerminalPinRequired] = useState(settings.terminalPinRequired ?? false);
  const [showRevisionsOnDocuments, setShowRevisionsOnDocuments] = useState(settings.showRevisionsOnDocuments);
  const [showOrderRevisionOnDocuments, setShowOrderRevisionOnDocuments] = useState(
    settings.showOrderRevisionOnDocuments
  );
  const [purchaseOrderBarcode, setPurchaseOrderBarcode] = useState(settings.purchaseOrderBarcode);
  const [extraDescriptionDocuments, setExtraDescriptionDocuments] = useState<ExtraDescriptionDocument[]>(
    settings.extraDescriptionDocuments
  );
  // "" = ingen gräns (null on the API).
  const [overReceiptPercent, setOverReceiptPercent] = useState(formatPercent(settings.purchaseOverReceiptPercent));
  const [overDeliveryPercent, setOverDeliveryPercent] = useState(formatPercent(settings.salesOverDeliveryPercent));
  const [overDeliverySaved, setOverDeliverySaved] = useState(false);
  const [overReceiptSaved, setOverReceiptSaved] = useState(false);
  // Varna vid fler påminnelser än (the IO list's Påminn om …).
  const [reminderWarnLimit, setReminderWarnLimit] = useState(String(settings.purchaseReminderWarnLimit));
  const [reminderWarnLimitSaved, setReminderWarnLimitSaved] = useState(false);
  // Rest som förslag i antalsfältet: one box per routine.
  const [restSuggest, setRestSuggest] = useState<Record<RestSuggestKey, boolean>>({
    restSuggestReceipt: settings.restSuggestReceipt,
    restSuggestDelivery: settings.restSuggestDelivery,
    restSuggestReport: settings.restSuggestReport,
    restSuggestStamp: settings.restSuggestStamp,
  });
  const [materialShortage, setMaterialShortage] = useState(settings.manufacturingMaterialShortage);
  const [printWorkOrder, setPrintWorkOrder] = useState(settings.terminalPrintWorkOrder);
  const [palletMismatch, setPalletMismatch] = useState(settings.palletCardAllowQuantityMismatch);
  const [batchTracking, setBatchTracking] = useState(settings.batchTrackingEnabled);
  const [multipleWarehouses, setMultipleWarehouses] = useState(settings.multipleWarehouses);
  const [palletCardCode, setPalletCardCode] = useState(settings.palletCardCode);
  const [longOperationWeeks, setLongOperationWeeks] = useState(String(settings.planningLongOperationWeeks));
  const [longOperationSaved, setLongOperationSaved] = useState(false);
  // Standardledtid/Standardkötid för tillverkning (working days, one decimal).
  const [defaultLeadTimeDays, setDefaultLeadTimeDays] = useState(String(settings.planningDefaultLeadTimeDays));
  const [defaultLeadTimeSaved, setDefaultLeadTimeSaved] = useState(false);
  const [queueTimeDays, setQueueTimeDays] = useState(String(settings.planningQueueTimeDays));
  const [queueTimeSaved, setQueueTimeSaved] = useState(false);
  // Prognos and ABC-analys (#10): whole numbers, saved on blur. The two ABC
  // limits are always sent together.
  const [forecastHistory, setForecastHistory] = useState(String(settings.planningForecastHistoryMonths));
  const [forecastHorizon, setForecastHorizon] = useState(String(settings.planningForecastHorizonMonths));
  const [abcPeriod, setAbcPeriod] = useState(String(settings.planningAbcPeriodMonths));
  const [abcA, setAbcA] = useState(String(settings.planningAbcClassAPercent));
  const [abcB, setAbcB] = useState(String(settings.planningAbcClassBPercent));
  const [planSaved, setPlanSaved] = useState<string | null>(null);
  const [quoteValidityDays, setQuoteValidityDays] = useState(String(settings.quoteValidityDays));
  const [quoteValiditySaved, setQuoteValiditySaved] = useState(false);
  const [setupArticle, setSetupArticle] = useState<ArticlePickerValue | null>(setupChargeArticle);
  const [supplierMode, setSupplierMode] = useState(settings.supplierDeliveryDayMode);
  const [supplierTransit, setSupplierTransit] = useState(String(settings.supplierTransitDays));
  const [customerMode, setCustomerMode] = useState(settings.customerDeliveryDayMode);
  const [customerTransit, setCustomerTransit] = useState(String(settings.customerTransitDays));
  // The last saved transit days, so a blur without a change saves nothing.
  const [savedTransit, setSavedTransit] = useState({
    supplier: settings.supplierTransitDays,
    customer: settings.customerTransitDays,
  });
  const [transitSaved, setTransitSaved] = useState(false);
  // Marginal i leveransprecisionen (#29): whole days per side; För tidig före
  // "" = av (null on the API). The last saved values, so a blur without a
  // change saves nothing.
  const precisionFromSettings = (s: SystemSettings): Record<PrecisionField, string> => ({
    salesLate: String(s.precisionSalesLateMarginDays),
    salesEarly: s.precisionSalesEarlyMarginDays === null ? "" : String(s.precisionSalesEarlyMarginDays),
    purchaseLate: String(s.precisionPurchaseLateMarginDays),
    purchaseEarly: s.precisionPurchaseEarlyMarginDays === null ? "" : String(s.precisionPurchaseEarlyMarginDays),
  });
  const [precision, setPrecision] = useState(() => precisionFromSettings(settings));
  const [savedPrecision, setSavedPrecision] = useState(() => precisionFromSettings(settings));
  const [precisionSaved, setPrecisionSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // The server's last known settings: a blur on a field whose value is
  // unchanged saves nothing.
  const lastSaved = useRef<SystemSettings>(settings);

  async function save(body: Partial<SystemSettings>) {
    setError(null);
    setPending(true);
    try {
      const updated = await apiFetch<SystemSettings>("/api/v1/settings", {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      lastSaved.current = updated;
      return updated;
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte spara inställningen"));
      return null;
    } finally {
      setPending(false);
    }
  }

  async function toggle() {
    const updated = await save({ allowMultipleStamps: !allowMultipleStamps });
    if (updated) setAllowMultipleStamps(updated.allowMultipleStamps);
  }

  async function toggleTimeKindSplit() {
    const updated = await save({ timeKindSplit: !timeKindSplit });
    if (updated) setTimeKindSplit(updated.timeKindSplit);
  }

  async function toggleTerminalPinRequired() {
    const updated = await save({ terminalPinRequired: !terminalPinRequired });
    if (updated) setTerminalPinRequired(updated.terminalPinRequired);
  }

  async function toggleShowRevisions() {
    const updated = await save({ showRevisionsOnDocuments: !showRevisionsOnDocuments });
    if (updated) setShowRevisionsOnDocuments(updated.showRevisionsOnDocuments);
  }

  async function toggleShowOrderRevision() {
    const updated = await save({ showOrderRevisionOnDocuments: !showOrderRevisionOnDocuments });
    if (updated) setShowOrderRevisionOnDocuments(updated.showOrderRevisionOnDocuments);
  }

  async function togglePurchaseOrderBarcode() {
    const updated = await save({ purchaseOrderBarcode: !purchaseOrderBarcode });
    if (updated) setPurchaseOrderBarcode(updated.purchaseOrderBarcode);
  }

  // Saves the whole list in canonical order; the checkbox follows the server's answer.
  async function toggleExtraDescriptionDocument(kind: ExtraDescriptionDocument) {
    const next = EXTRA_DESCRIPTION_DOCUMENTS.filter((k) =>
      k === kind ? !extraDescriptionDocuments.includes(k) : extraDescriptionDocuments.includes(k)
    );
    const updated = await save({ extraDescriptionDocuments: next });
    if (updated) setExtraDescriptionDocuments(updated.extraDescriptionDocuments);
  }

  // badInput: Firefox lets letters into a number field and then reports the
  // value as "" — which here would silently mean "no limit".
  async function saveOverReceipt(badInput: boolean) {
    setOverReceiptSaved(false);
    const trimmed = overReceiptPercent.trim().replace(",", ".");
    const percent = trimmed === "" ? null : Number(trimmed);
    if (badInput || (percent !== null && (!Number.isFinite(percent) || percent < 0 || percent > 1000))) {
      setError("Tillåten överleverans måste vara 0–1000 % eller tomt för ingen gräns");
      return;
    }
    if (percent === lastSaved.current.purchaseOverReceiptPercent) return;
    const updated = await save({ purchaseOverReceiptPercent: percent });
    if (updated) {
      setOverReceiptPercent(formatPercent(updated.purchaseOverReceiptPercent));
      setOverReceiptSaved(true);
    }
  }

  async function saveReminderWarnLimit(badInput: boolean) {
    setReminderWarnLimitSaved(false);
    const trimmed = reminderWarnLimit.trim();
    const value = trimmed === "" ? NaN : Number(trimmed);
    if (badInput || !Number.isInteger(value) || value < 1 || value > 1000) {
      setError("Varna vid fler påminnelser än måste vara ett heltal 1–1000");
      return;
    }
    if (value === lastSaved.current.purchaseReminderWarnLimit) return;
    const updated = await save({ purchaseReminderWarnLimit: value });
    if (updated) {
      setReminderWarnLimit(String(updated.purchaseReminderWarnLimit));
      setReminderWarnLimitSaved(true);
    }
  }

  // Same rules as saveOverReceipt, for the sales side (#24).
  async function saveOverDelivery(badInput: boolean) {
    setOverDeliverySaved(false);
    const trimmed = overDeliveryPercent.trim().replace(",", ".");
    const percent = trimmed === "" ? null : Number(trimmed);
    if (badInput || (percent !== null && (!Number.isFinite(percent) || percent < 0 || percent > 1000))) {
      setError("Tillåten överleverans måste vara 0–1000 % eller tomt för ingen gräns");
      return;
    }
    if (percent === lastSaved.current.salesOverDeliveryPercent) return;
    const updated = await save({ salesOverDeliveryPercent: percent });
    if (updated) {
      setOverDeliveryPercent(formatPercent(updated.salesOverDeliveryPercent));
      setOverDeliverySaved(true);
    }
  }

  // The box follows the server's answer.
  async function toggleRestSuggest(key: RestSuggestKey) {
    const updated = await save({ [key]: !restSuggest[key] });
    if (updated) setRestSuggest((current) => ({ ...current, [key]: updated[key] }));
  }

  async function changeMaterialShortage(next: SystemSettings["manufacturingMaterialShortage"]) {
    const updated = await save({ manufacturingMaterialShortage: next });
    if (updated) setMaterialShortage(updated.manufacturingMaterialShortage);
  }

  async function changePrintWorkOrder(next: TerminalPrintWorkOrder) {
    const updated = await save({ terminalPrintWorkOrder: next });
    if (updated) setPrintWorkOrder(updated.terminalPrintWorkOrder);
  }

  async function togglePalletMismatch() {
    const updated = await save({ palletCardAllowQuantityMismatch: !palletMismatch });
    if (updated) setPalletMismatch(updated.palletCardAllowQuantityMismatch);
  }

  async function toggleBatchTracking() {
    const updated = await save({ batchTrackingEnabled: !batchTracking });
    if (updated) setBatchTracking(updated.batchTrackingEnabled);
  }

  async function toggleMultipleWarehouses() {
    const updated = await save({ multipleWarehouses: !multipleWarehouses });
    if (updated) setMultipleWarehouses(updated.multipleWarehouses);
  }

  async function changePalletCardCode(next: SystemSettings["palletCardCode"]) {
    const updated = await save({ palletCardCode: next });
    if (updated) setPalletCardCode(updated.palletCardCode);
  }

  async function saveLongOperationWeeks(badInput: boolean) {
    setLongOperationSaved(false);
    const trimmed = longOperationWeeks.trim().replace(",", ".");
    const weeks = trimmed === "" ? NaN : Number(trimmed);
    if (badInput || !Number.isFinite(weeks) || weeks < 0 || weeks > 104) {
      setError("Orimligt mycket tid måste vara 0–104 veckor (0 = ingen varning)");
      return;
    }
    if (weeks === lastSaved.current.planningLongOperationWeeks) return;
    const updated = await save({ planningLongOperationWeeks: weeks });
    if (updated) {
      setLongOperationWeeks(String(updated.planningLongOperationWeeks));
      setLongOperationSaved(true);
    }
  }

  // Both lead-time settings share the server's rule: 0–60 working days with
  // at most one decimal (the resources' Kötid (dagar) has the same precision).
  function parseLeadTimeDays(raw: string, badInput: boolean): number | null {
    const trimmed = raw.trim().replace(",", ".");
    const days = trimmed === "" ? NaN : Number(trimmed);
    if (badInput || !Number.isFinite(days) || days < 0 || days > 60) return null;
    if (Math.round(days * 10) !== days * 10) return null;
    return days;
  }

  async function saveDefaultLeadTimeDays(badInput: boolean) {
    setDefaultLeadTimeSaved(false);
    const days = parseLeadTimeDays(defaultLeadTimeDays, badInput);
    if (days === null) {
      setError("Standardledtid måste vara 0–60 dagar med högst en decimal (0 = ingen standardledtid)");
      return;
    }
    if (days === lastSaved.current.planningDefaultLeadTimeDays) return;
    const updated = await save({ planningDefaultLeadTimeDays: days });
    if (updated) {
      setDefaultLeadTimeDays(String(updated.planningDefaultLeadTimeDays));
      setDefaultLeadTimeSaved(true);
    }
  }

  async function saveQueueTimeDays(badInput: boolean) {
    setQueueTimeSaved(false);
    const days = parseLeadTimeDays(queueTimeDays, badInput);
    if (days === null) {
      setError("Kötid mellan operationer måste vara 0–60 dagar med högst en decimal (0 = ingen kötid)");
      return;
    }
    if (days === lastSaved.current.planningQueueTimeDays) return;
    const updated = await save({ planningQueueTimeDays: days });
    if (updated) {
      setQueueTimeDays(String(updated.planningQueueTimeDays));
      setQueueTimeSaved(true);
    }
  }

  function wholeNumber(raw: string, badInput: boolean, min: number, max: number): number | null {
    const trimmed = raw.trim();
    const value = trimmed === "" ? NaN : Number(trimmed);
    if (badInput || !Number.isInteger(value) || value < min || value > max) return null;
    return value;
  }

  async function savePlanMonths(
    key: "forecastHistory" | "forecastHorizon" | "abcPeriod",
    raw: string,
    badInput: boolean
  ) {
    setPlanSaved(null);
    const spec = {
      forecastHistory: { field: "planningForecastHistoryMonths", max: 36, label: "Prognos — historik", set: setForecastHistory },
      forecastHorizon: { field: "planningForecastHorizonMonths", max: 24, label: "Prognos — horisont", set: setForecastHorizon },
      abcPeriod: { field: "planningAbcPeriodMonths", max: 36, label: "ABC — period", set: setAbcPeriod },
    }[key];
    const value = wholeNumber(raw, badInput, 1, spec.max);
    if (value === null) {
      setError(`${spec.label} måste vara ett heltal 1–${spec.max} månader`);
      return;
    }
    if (value === lastSaved.current[spec.field as keyof SystemSettings]) return;
    const updated = await save({ [spec.field]: value });
    if (updated) {
      spec.set(String(updated[spec.field as keyof SystemSettings]));
      setPlanSaved(key);
    }
  }

  // The class limits are a pair: both are sent whichever field was edited.
  async function saveAbcLimits(badInput: boolean) {
    setPlanSaved(null);
    const a = wholeNumber(abcA, badInput, 1, 100);
    const b = wholeNumber(abcB, badInput, 1, 100);
    if (a === null || b === null) {
      setError("ABC — gräns A och B måste vara heltal 1–100 procent");
      return;
    }
    if (a >= b) {
      setError("ABC — gräns A måste vara lägre än gräns B");
      return;
    }
    if (a === lastSaved.current.planningAbcClassAPercent && b === lastSaved.current.planningAbcClassBPercent) return;
    const updated = await save({ planningAbcClassAPercent: a, planningAbcClassBPercent: b });
    if (updated) {
      setAbcA(String(updated.planningAbcClassAPercent));
      setAbcB(String(updated.planningAbcClassBPercent));
      setPlanSaved("abcLimits");
    }
  }

  async function saveQuoteValidityDays(badInput: boolean) {
    setQuoteValiditySaved(false);
    const value = quoteValidityDays.trim() === "" ? NaN : Number(quoteValidityDays);
    if (badInput || !Number.isInteger(value) || value < 0 || value > 365) {
      setError("Offertens giltighetstid måste vara ett heltal 0–365 dagar (0 = ingen giltighetstid)");
      return;
    }
    if (value === lastSaved.current.quoteValidityDays) return;
    const updated = await save({ quoteValidityDays: value });
    if (updated) {
      setQuoteValidityDays(String(updated.quoteValidityDays));
      setQuoteValiditySaved(true);
    }
  }

  // Saved at once; the picker follows the server's answer (a failed save keeps the old pick).
  async function changeSetupChargeArticle(next: ArticlePickerValue | null) {
    const updated = await save({ setupChargeArticleId: next ? next.id : null });
    if (updated) setSetupArticle(updated.setupChargeArticleId ? next : null);
  }

  async function changeDeliveryDayMode(side: "supplier" | "customer", next: DeliveryDayMode) {
    const updated = await save(
      side === "supplier" ? { supplierDeliveryDayMode: next } : { customerDeliveryDayMode: next }
    );
    if (!updated) return;
    if (side === "supplier") setSupplierMode(updated.supplierDeliveryDayMode);
    else setCustomerMode(updated.customerDeliveryDayMode);
  }

  async function saveTransit(side: "supplier" | "customer") {
    setTransitSaved(false);
    const text = side === "supplier" ? supplierTransit : customerTransit;
    const days = text.trim() === "" ? NaN : Number(text);
    if (!Number.isInteger(days) || days < 0 || days > 60) {
      setError("Transportdagar måste vara ett heltal 0–60");
      return;
    }
    if (days === savedTransit[side]) return;
    const updated = await save(side === "supplier" ? { supplierTransitDays: days } : { customerTransitDays: days });
    if (!updated) return;
    if (side === "supplier") setSupplierTransit(String(updated.supplierTransitDays));
    else setCustomerTransit(String(updated.customerTransitDays));
    setSavedTransit({ supplier: updated.supplierTransitDays, customer: updated.customerTransitDays });
    setTransitSaved(true);
  }

  async function savePrecision(field: PrecisionField, badInput: boolean) {
    setPrecisionSaved(false);
    const spec = PRECISION_FIELDS[field];
    const text = precision[field].trim();
    if (text === savedPrecision[field] && !badInput) return;
    let value: number | null = null;
    if (text !== "" || !spec.optional) {
      value = wholeNumber(text, badInput, 0, 365);
      if (value === null) {
        setError(`${spec.label} måste vara ett heltal 0–365 dagar${spec.optional ? " (tomt = av)" : ""}`);
        return;
      }
    }
    const updated = await save({ [spec.apiField]: value });
    if (!updated) return;
    const next = precisionFromSettings(updated);
    setPrecision((current) => ({ ...current, [field]: next[field] }));
    setSavedPrecision(next);
    setPrecisionSaved(true);
  }

  function precisionInput(field: PrecisionField) {
    const spec = PRECISION_FIELDS[field];
    return (
      <label className={styles.transit}>
        {spec.short}
        <input
          type="number"
          min="0"
          max={365}
          step="1"
          aria-label={spec.label}
          placeholder={spec.optional ? "Av" : undefined}
          className={styles.numberInput}
          value={precision[field]}
          disabled={pending}
          onChange={(e) => {
            setPrecisionSaved(false);
            const value = e.target.value;
            setPrecision((current) => ({ ...current, [field]: value }));
          }}
          onBlur={(e) => savePrecision(field, e.currentTarget.validity.badInput)}
        />
      </label>
    );
  }

  return (
    <div className={styles.card}>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>Tillåt flera samtidiga stämplingar</div>
          <div className={styles.description}>
            Av: hemvyn i stämpelterminalen erbjuder inte att stämpla in på ännu ett arbete så länge en stämpling
            redan är öppen — stämpla ut den först. På: knappen erbjuds ändå. Gäller bara det här valet i hemvyn —
            markerar man flera operationer och trycker Starta valda i operationsväljaren blir man ändå instämplad
            på alla samtidigt, oavsett detta läge.
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={allowMultipleStamps}
          aria-label="Tillåt flera samtidiga stämplingar"
          className={styles.switch}
          data-on={allowMultipleStamps}
          disabled={pending}
          onClick={toggle}
        >
          <span className={styles.knob} aria-hidden="true" />
        </button>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>Dela tid i ställ och produktion</div>
          <div className={styles.description}>
            På: stämpelterminalen frågar om tiden är Ställ eller Produktion när man stämplar in på en operation,
            och Rapportera tid och Tidrapporter får fältet Typ. Efterkalkylen och Kalkylutfall kan då visa
            verklig ställtid och stycktid var för sig. Av: all tid på en operation räknas som Ej uppdelad, precis
            som förut. Redan registrerad tid förblir Ej uppdelad.
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={timeKindSplit}
          aria-label="Dela tid i ställ och produktion"
          className={styles.switch}
          data-on={timeKindSplit}
          disabled={pending}
          onClick={toggleTimeKindSplit}
        >
          <span className={styles.knob} aria-hidden="true" />
        </button>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>Kräv kod i stämpelterminalen</div>
          <div className={styles.description}>
            På: efter anställningsnumret frågar stämpelterminalen efter den anställdes egen kod på 4 siffror, innan
            stämpling, rapportering och meddelanden öppnas. Första gången väljer den anställde sin kod själv i
            terminalen. En glömd kod nollställs på personalkortet (Personal &amp; lön → Anställda → Nollställ
            terminalkoden). Av: terminalen frågar bara efter anställningsnumret.
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={terminalPinRequired}
          aria-label="Kräv kod i stämpelterminalen"
          className={styles.switch}
          data-on={terminalPinRequired}
          disabled={pending}
          onClick={toggleTerminalPinRequired}
        >
          <span className={styles.knob} aria-hidden="true" />
        </button>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>Skriv ut arbetsorder och ritning vid instämpling</div>
          <div className={styles.description}>
            När stämpelterminalen skriver ut arbetsordern av sig själv — tillverkningsordern med ritningarna som extra
            sidor, samma utskrift som Skriv ut TO. Första operationen: när någon stämplar in på ordern första gången.
            Alla operationer: första gången någon stämplar in på varje operation. Manuellt: bara med knappen Skriv ut
            arbetsorder i terminalen, som finns i alla lägena.
          </div>
        </div>
        <div style={{ flexShrink: 0, width: 180 }}>
          <Select
            aria-label="Skriv ut arbetsorder och ritning vid instämpling"
            value={printWorkOrder}
            disabled={pending}
            onChange={(e) => changePrintWorkOrder(terminalPrintWorkOrderOf(e.target.value))}
          >
            {TERMINAL_PRINT_WORK_ORDER_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {TERMINAL_PRINT_WORK_ORDER_LABELS[mode]}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>Visa revisioner på dokument</div>
          <div className={styles.description}>
            På: aktiv artikelrevision och ritningsnummer med aktiv ritningsrevision skrivs ut per orderrad på
            offert, orderbekräftelse, inköpsorder och förfrågan. Revisionerna hanteras på artikelkortets flik
            Revisioner.
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={showRevisionsOnDocuments}
          aria-label="Visa revisioner på dokument"
          className={styles.switch}
          data-on={showRevisionsOnDocuments}
          disabled={pending}
          onClick={toggleShowRevisions}
        >
          <span className={styles.knob} aria-hidden="true" />
        </button>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>Visa orderns revision på dokument</div>
          <div className={styles.description}>
            På: orderns revision skrivs ut efter ordernumret (t.ex. IO2500123 / 2) på offert, orderbekräftelse och
            inköpsorder.
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={showOrderRevisionOnDocuments}
          aria-label="Visa orderns revision på dokument"
          className={styles.switch}
          data-on={showOrderRevisionOnDocuments}
          disabled={pending}
          onClick={toggleShowOrderRevision}
        >
          <span className={styles.knob} aria-hidden="true" />
        </button>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>Streckkod på inköpsorder</div>
          <div className={styles.description}>
            På: inköpsorderns PDF har ordernumret som streckkod uppe till höger, så en utskriven order kan skannas i
            inleveransen. Gäller även den PDF som skickas till leverantören.
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={purchaseOrderBarcode}
          aria-label="Streckkod på inköpsorder"
          className={styles.switch}
          data-on={purchaseOrderBarcode}
          disabled={pending}
          onClick={togglePurchaseOrderBarcode}
        >
          <span className={styles.knob} aria-hidden="true" />
        </button>
      </div>
      <div className={styles.section}>
        <div className={styles.texts}>
          <div className={styles.label}>Extra benämning på dokument</div>
          <div className={styles.description}>
            Artikelns extra benämning skrivs ut under benämningen på de valda dokumenten.
          </div>
        </div>
        <div className={styles.checkGrid}>
          {EXTRA_DESCRIPTION_DOCUMENTS.map((kind) => (
            <label key={kind} className={styles.check}>
              <Checkbox
                checked={extraDescriptionDocuments.includes(kind)}
                disabled={pending}
                onChange={() => toggleExtraDescriptionDocument(kind)}
              />
              {EXTRA_DESCRIPTION_DOCUMENT_LABELS[kind]}
            </label>
          ))}
        </div>
      </div>
      <div className={styles.section}>
        <div className={styles.texts}>
          <div className={styles.label}>Rest som förslag i antalsfältet</div>
          <div className={styles.description}>
            Markerad: antalsfältet fylls i med det som återstår på raden eller operationen. Omarkerad: fältet börjar
            tomt och du skriver antalet själv. Vid Stämpling fylls Antal OK bara i när ingen annan har en pågående
            stämpling på samma operation. Gäller även Pågående när du stämplar ut någon där.
          </div>
        </div>
        <div className={styles.checkGrid}>
          {REST_SUGGEST_FIELDS.map(([key, label]) => (
            <label key={key} className={styles.check}>
              <Checkbox checked={restSuggest[key]} disabled={pending} onChange={() => toggleRestSuggest(key)} />
              {label}
            </label>
          ))}
        </div>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>Tillåten överleverans på inköpsorder (%)</div>
          <div className={styles.description}>
            Hur mycket mer än beställt antal som får tas emot på en inköpsorderrad, i procent av radens beställda
            antal. 0 = aldrig mer än beställt. Tomt fält = ingen gräns.
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input
            type="number"
            min="0"
            max={1000}
            step="any"
            placeholder="Ingen gräns"
            aria-label="Tillåten överleverans på inköpsorder (%)"
            className={styles.numberInput}
            style={{ width: 120 }}
            value={overReceiptPercent}
            disabled={pending}
            onChange={(e) => {
              setOverReceiptSaved(false);
              setOverReceiptPercent(e.target.value);
            }}
            onBlur={(e) => saveOverReceipt(e.currentTarget.validity.badInput)}
          />
          {overReceiptSaved && <span className={styles.saved}>Sparat</span>}
        </div>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>Varna vid fler påminnelser än</div>
          <div className={styles.description}>
            När flera inköpsordrar påminns samtidigt från inköpsorderlistan (Påminn om ordererkännande eller leverans)
            varnar Nav om fler påminnelser än så här ska skickas. Man kan skicka ändå efter varningen.
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input
            type="number"
            min="1"
            max={1000}
            step="1"
            aria-label="Varna vid fler påminnelser än"
            className={styles.numberInput}
            style={{ width: 120 }}
            value={reminderWarnLimit}
            disabled={pending}
            onChange={(e) => {
              setReminderWarnLimitSaved(false);
              setReminderWarnLimit(e.target.value);
            }}
            onBlur={(e) => saveReminderWarnLimit(e.currentTarget.validity.badInput)}
          />
          {reminderWarnLimitSaved && <span className={styles.saved}>Sparat</span>}
        </div>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>Tillåten överleverans på kundorder (%)</div>
          <div className={styles.description}>
            Hur mycket mer än beställt antal som får levereras på en kundorderrad, i procent av radens beställda
            antal. 0 = aldrig mer än beställt. Tomt fält = ingen gräns. Gäller kunder med Systemets förval — kundkortet
            kan tillåta eller spärra överleverans för en enskild kund.
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input
            type="number"
            min="0"
            max={1000}
            step="any"
            placeholder="Ingen gräns"
            aria-label="Tillåten överleverans på kundorder (%)"
            className={styles.numberInput}
            style={{ width: 120 }}
            value={overDeliveryPercent}
            disabled={pending}
            onChange={(e) => {
              setOverDeliverySaved(false);
              setOverDeliveryPercent(e.target.value);
            }}
            onBlur={(e) => saveOverDelivery(e.currentTarget.validity.badInput)}
          />
          {overDeliverySaved && <span className={styles.saved}>Sparat</span>}
        </div>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>Materialbrist vid rapportering</div>
          <div className={styles.description}>
            Vad som händer när en rapportering drar mer ingående material än vad som finns. Ingen kontroll: ingen
            kontroll görs. Varning: du får frågan Rapportera ändå? innan något sparas. Spärr: rapporteringen
            nekas. Tillgängligt = artikelns totala saldo på alla lagerplatser. Gäller utstämpling, Slutför
            operation, Slutför order, Förbruka och inleverans på legorader.
          </div>
        </div>
        {/* Fixed width: in the flex row the long description would otherwise
            squeeze the select until the chosen value no longer shows. */}
        <div style={{ flexShrink: 0, width: 160 }}>
          <Select
            aria-label="Materialbrist vid rapportering"
            value={materialShortage}
            disabled={pending}
            onChange={(e) => changeMaterialShortage(e.target.value as SystemSettings["manufacturingMaterialShortage"])}
          >
            <option value="none">Ingen kontroll</option>
            <option value="warn">Varning</option>
            <option value="block">Spärr</option>
          </Select>
        </div>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>Kod på pallkort</div>
          <div className={styles.description}>
            Om pallkortet får en streckkod eller QR-kod för artikelnumret och ordernumret. Gäller interna kort och
            kunder som inte har ett eget val på kundkortet.
          </div>
        </div>
        <div style={{ flexShrink: 0, width: 160 }}>
          <Select
            aria-label="Kod på pallkort"
            value={palletCardCode}
            disabled={pending}
            onChange={(e) => changePalletCardCode(e.target.value as SystemSettings["palletCardCode"])}
          >
            <option value="none">Ingen</option>
            <option value="barcode">Streckkod</option>
            <option value="qr">QR-kod</option>
          </Select>
        </div>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>Tillåt utskrift av pallkort även om kollina inte stämmer med totalt antal</div>
          <div className={styles.description}>
            Av: Skriv ut i dialogen Pallkort är avstängd så länge kollina inte summerar till totalt antal. På: du
            varnas men kan skriva ut ändå.
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={palletMismatch}
          aria-label="Tillåt utskrift av pallkort även om kollina inte stämmer med totalt antal"
          className={styles.switch}
          data-on={palletMismatch}
          disabled={pending}
          onClick={togglePalletMismatch}
        >
          <span className={styles.knob} aria-hidden="true" />
        </button>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>Använd batch- och serienummer</div>
          <div className={styles.description}>
            På: artikelkortet får väljaren Spårning (Ingen, Batch eller Serienummer), och lagerrutinerna håller reda på
            vilken batch eller vilket serienummer saldot tillhör. Av: allt fungerar som förut. Kan bara stängas av när ingen
            artikel är spårad.
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={batchTracking}
          aria-label="Använd batch- och serienummer"
          className={styles.switch}
          data-on={batchTracking}
          disabled={pending}
          onClick={toggleBatchTracking}
        >
          <span className={styles.knob} aria-hidden="true" />
        </button>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>Flera lager</div>
          <div className={styles.description}>
            På: lagerplatserna hör till lager som du lägger upp under Lager → Lagerplatser, och lagret visas framför
            platsens namn. Av: Nav har ett lager som inte visas, och nya lagerplatser hamnar i det. Kan bara stängas av
            när högst ett lager används.
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={multipleWarehouses}
          aria-label="Flera lager"
          className={styles.switch}
          data-on={multipleWarehouses}
          disabled={pending}
          onClick={toggleMultipleWarehouses}
        >
          <span className={styles.knob} aria-hidden="true" />
        </button>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>Orimligt mycket tid på en operation (veckor)</div>
          <div className={styles.description}>
            Planera, Flytta och en ny tillverkningsorder varnar när en operations återstående tid ensam skulle
            fylla resursen i fler vanliga veckor än så — oftast tider i fel enhet eller ett felskrivet antal.
            Operationen planeras ändå. 0 = ingen varning.
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input
            type="number"
            min="0"
            max={104}
            step="any"
            aria-label="Orimligt mycket tid på en operation (veckor)"
            className={styles.numberInput}
            value={longOperationWeeks}
            disabled={pending}
            onChange={(e) => {
              setLongOperationSaved(false);
              setLongOperationWeeks(e.target.value);
            }}
            onBlur={(e) => saveLongOperationWeeks(e.currentTarget.validity.badInput)}
          />
          {longOperationSaved && <span className={styles.saved}>Sparat</span>}
        </div>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>Standardledtid (dagar)</div>
          <div className={styles.description}>
            Tillverkningens ledtid i arbetsdagar för en tillverkad artikel som varken har <strong>Ledtid (dagar)</strong>{" "}
            ifyllt eller någon rutt. Har artikeln en rutt räknas ledtiden ur operationerna. Styr senaste startdatum i
            Tillverkningsförslag, tillverkningsorderns startdatum och det föreslagna färdigdatumet. 0 = ingen standardledtid.
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input
            type="number"
            min="0"
            max={60}
            step="any"
            aria-label="Standardledtid (dagar)"
            className={styles.numberInput}
            value={defaultLeadTimeDays}
            disabled={pending}
            onChange={(e) => {
              setDefaultLeadTimeSaved(false);
              setDefaultLeadTimeDays(e.target.value);
            }}
            onBlur={(e) => saveDefaultLeadTimeDays(e.currentTarget.validity.badInput)}
          />
          {defaultLeadTimeSaved && <span className={styles.saved}>Sparat</span>}
        </div>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>Kötid mellan operationer (dagar)</div>
          <div className={styles.description}>
            Arbetsdagar som läggs till mellan operationerna — inte före den första eller efter den sista. Gäller
            ledtiden ur rutten, Planera och Leveranstidskontrollen: nästa operation börjar tidigast arbetsdagen efter
            att den föregående är klar plus kötiden. 0 = ingen kötid.
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input
            type="number"
            min="0"
            max={60}
            step="any"
            aria-label="Kötid mellan operationer (dagar)"
            className={styles.numberInput}
            value={queueTimeDays}
            disabled={pending}
            onChange={(e) => {
              setQueueTimeSaved(false);
              setQueueTimeDays(e.target.value);
            }}
            onBlur={(e) => saveQueueTimeDays(e.currentTarget.validity.badInput)}
          />
          {queueTimeSaved && <span className={styles.saved}>Sparat</span>}
        </div>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>Prognos — historik (månader)</div>
          <div className={styles.description}>Antal hela månader före innevarande som förbrukningen räknas över när snittet för en prognosstyrd artikel tas fram (1–36).</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input
            type="number"
            min="1"
            max={36}
            step="1"
            aria-label="Prognos — historik (månader)"
            className={styles.numberInput}
            value={forecastHistory}
            disabled={pending}
            onChange={(e) => {
              setPlanSaved(null);
              setForecastHistory(e.target.value);
            }}
            onBlur={(e) => savePlanMonths("forecastHistory", e.currentTarget.value, e.currentTarget.validity.badInput)}
          />
          {planSaved === "forecastHistory" && <span className={styles.saved}>Sparat</span>}
        </div>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>Prognos — horisont (månader)</div>
          <div className={styles.description}>Hur många månader framåt (från och med innevarande) prognosen planeras och kan få eget antal (1–24).</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input
            type="number"
            min="1"
            max={24}
            step="1"
            aria-label="Prognos — horisont (månader)"
            className={styles.numberInput}
            value={forecastHorizon}
            disabled={pending}
            onChange={(e) => {
              setPlanSaved(null);
              setForecastHorizon(e.target.value);
            }}
            onBlur={(e) => savePlanMonths("forecastHorizon", e.currentTarget.value, e.currentTarget.validity.badInput)}
          />
          {planSaved === "forecastHorizon" && <span className={styles.saved}>Sparat</span>}
        </div>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>ABC — period (månader)</div>
          <div className={styles.description}>Antal hela månader före innevarande som förbrukningsvärdet i ABC-analysen räknas över (1–36).</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input
            type="number"
            min="1"
            max={36}
            step="1"
            aria-label="ABC — period (månader)"
            className={styles.numberInput}
            value={abcPeriod}
            disabled={pending}
            onChange={(e) => {
              setPlanSaved(null);
              setAbcPeriod(e.target.value);
            }}
            onBlur={(e) => savePlanMonths("abcPeriod", e.currentTarget.value, e.currentTarget.validity.badInput)}
          />
          {planSaved === "abcPeriod" && <span className={styles.saved}>Sparat</span>}
        </div>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>ABC — gräns A (%)</div>
          <div className={styles.description}>Klass A är de artiklar som tillsammans står för upp till så här många procent av förbrukningsvärdet. Sparas tillsammans med gräns B — A måste vara lägre än B.</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input
            type="number"
            min="1"
            max={99}
            step="1"
            aria-label="ABC — gräns A (%)"
            className={styles.numberInput}
            value={abcA}
            disabled={pending}
            onChange={(e) => {
              setPlanSaved(null);
              setAbcA(e.target.value);
            }}
            onBlur={(e) => saveAbcLimits(e.currentTarget.validity.badInput)}
          />
          {planSaved === "abcLimits" && <span className={styles.saved}>Sparat</span>}
        </div>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>ABC — gräns B (%)</div>
          <div className={styles.description}>Klass B går upp till denna gräns; resten är klass C. Heltal 2–100.</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input
            type="number"
            min="2"
            max={100}
            step="1"
            aria-label="ABC — gräns B (%)"
            className={styles.numberInput}
            value={abcB}
            disabled={pending}
            onChange={(e) => {
              setPlanSaved(null);
              setAbcB(e.target.value);
            }}
            onBlur={(e) => saveAbcLimits(e.currentTarget.validity.badInput)}
          />
          {planSaved === "abcLimits" && <span className={styles.saved}>Sparat</span>}
        </div>
      </div>
      <div className={styles.row}>
        <div className={styles.texts}>
          <div className={styles.label}>Offertens giltighetstid (dagar)</div>
          <div className={styles.description}>
            Ny offert får Giltig t.o.m. = i dag plus så här många dagar, och datumet skrivs ut på offerten. Kan
            ändras per offert. 0 = ingen giltighetstid.
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input
            type="number"
            min="0"
            max={365}
            step="1"
            aria-label="Offertens giltighetstid (dagar)"
            className={styles.numberInput}
            value={quoteValidityDays}
            disabled={pending}
            onChange={(e) => {
              setQuoteValiditySaved(false);
              setQuoteValidityDays(e.target.value);
            }}
            onBlur={(e) => saveQuoteValidityDays(e.currentTarget.validity.badInput)}
          />
          {quoteValiditySaved && <span className={styles.saved}>Sparat</span>}
        </div>
      </div>
      <div className={styles.row} style={{ flexWrap: "wrap" }}>
        <div className={styles.texts}>
          <div className={styles.label}>Ställkostnadsartikel</div>
          <div className={styles.description}>
            Kundprisets ställpris läggs som en egen rad med den här artikeln när en artikel med ställpris läggs på en
            offert eller order. Tom = av.
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", minWidth: 0 }}>
          <div style={{ width: 260, maxWidth: "100%" }}>
            <ArticlePicker
              id="setupChargeArticle"
              value={setupArticle}
              onChange={(article) => {
                if (article) void changeSetupChargeArticle(article);
              }}
            />
          </div>
          {setupArticle && (
            <Button
              type="button"
              size="small"
              variant="ghost"
              disabled={pending}
              onClick={() => void changeSetupChargeArticle(null)}
            >
              Ingen
            </Button>
          )}
        </div>
      </div>
      <div className={styles.section}>
        <div className={styles.texts}>
          <div className={styles.label}>Leveransdagar</div>
          <div className={styles.description}>
            Transportdagar räknas i arbetsdagar. Gäller leverantörer och kunder som inte har en egen inställning.
          </div>
        </div>
        <div className={styles.sideRow}>
          <div className={styles.sideLabel}>Leverantörer — Dagarna avser</div>
          <div className={styles.sideControls}>
            <div className={styles.modeSelect}>
              <Select
                aria-label="Leverantörer — Dagarna avser"
                value={supplierMode}
                onChange={(e) => changeDeliveryDayMode("supplier", e.target.value as DeliveryDayMode)}
              >
                <option value="arrival">Ankomst till oss</option>
                <option value="dispatch">Avsändning från leverantören</option>
              </Select>
            </div>
            <label className={styles.transit}>
              Transportdagar
              <input
                type="number"
                min="0"
                step="1"
                className={styles.numberInput}
                value={supplierTransit}
                onChange={(e) => {
                  setTransitSaved(false);
                  setSupplierTransit(e.target.value);
                }}
                onBlur={() => saveTransit("supplier")}
              />
            </label>
          </div>
        </div>
        <div className={styles.sideRow}>
          <div className={styles.sideLabel}>Kunder — Dagarna avser</div>
          <div className={styles.sideControls}>
            <div className={styles.modeSelect}>
              <Select
                aria-label="Kunder — Dagarna avser"
                value={customerMode}
                onChange={(e) => changeDeliveryDayMode("customer", e.target.value as DeliveryDayMode)}
              >
                <option value="arrival">Ankomst till kunden</option>
                <option value="dispatch">Avsändning från oss</option>
              </Select>
            </div>
            <label className={styles.transit}>
              Transportdagar
              <input
                type="number"
                min="0"
                step="1"
                className={styles.numberInput}
                value={customerTransit}
                onChange={(e) => {
                  setTransitSaved(false);
                  setCustomerTransit(e.target.value);
                }}
                onBlur={() => saveTransit("customer")}
              />
            </label>
          </div>
        </div>
        {transitSaved && <span className={styles.saved}>Sparat</span>}
      </div>
      <div className={styles.section}>
        <div className={styles.texts}>
          <div className={styles.label}>Leveransprecision</div>
          <div className={styles.description}>
            Marginalerna i Rapporter → Leveransprecision, i hela dagar mot förväntat leveransdatum. En leverans är sen
            först när den kommer mer än <strong>Sen efter</strong> dagar efter datumet (0 = redan dagen efter), och för
            tidig när den kommer mer än <strong>För tidig före</strong> dagar före (tomt = av, tidiga leveranser räknas
            som i tid). För tidiga leveranser sänker precisionen precis som sena.
          </div>
        </div>
        <div className={styles.sideRow}>
          <div className={styles.sideLabel}>Kundordrar</div>
          <div className={styles.sideControls}>
            {precisionInput("salesLate")}
            {precisionInput("salesEarly")}
          </div>
        </div>
        <div className={styles.sideRow}>
          <div className={styles.sideLabel}>Inköpsordrar</div>
          <div className={styles.sideControls}>
            {precisionInput("purchaseLate")}
            {precisionInput("purchaseEarly")}
          </div>
        </div>
        {precisionSaved && <span className={styles.saved}>Sparat</span>}
      </div>
      {error && <p className={styles.error}>{error}</p>}
    </div>
  );
}

type PrecisionField = "salesLate" | "salesEarly" | "purchaseLate" | "purchaseEarly";

const PRECISION_FIELDS: Record<
  PrecisionField,
  { apiField: keyof SystemSettings; label: string; short: string; optional: boolean }
> = {
  salesLate: { apiField: "precisionSalesLateMarginDays", label: "Kundordrar — Sen efter (dagar)", short: "Sen efter (dagar)", optional: false },
  salesEarly: { apiField: "precisionSalesEarlyMarginDays", label: "Kundordrar — För tidig före (dagar)", short: "För tidig före (dagar)", optional: true },
  purchaseLate: { apiField: "precisionPurchaseLateMarginDays", label: "Inköpsordrar — Sen efter (dagar)", short: "Sen efter (dagar)", optional: false },
  purchaseEarly: { apiField: "precisionPurchaseEarlyMarginDays", label: "Inköpsordrar — För tidig före (dagar)", short: "För tidig före (dagar)", optional: true },
};

function formatPercent(value: number | null): string {
  return value === null ? "" : String(value);
}
