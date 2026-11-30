"use client";

import { useState, type FormEvent } from "react";
import { Button } from "../ui/Button";
import { Field, Input, Select, Toggle } from "../ui/Field";
import { Form, FormActions, FormError, FormHint, FormNotice, FormRow } from "../ui/Form";
import { SectionHeading } from "../ui/SectionHeading";
import { apiFetch } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import { confirmDelete } from "../../lib/confirm";
import { useUnsavedGuard } from "../../lib/unsavedGuard";
import {
  INVOICE_SCAN_AI_MODE_LABELS,
  INVOICE_SCAN_AI_MODEL_LABELS,
  type InvoiceScanAiMode,
  type InvoiceScanAiModel,
  type InvoiceScanSettings,
  type MailboxSettings,
} from "../../lib/invoiceScan";
import cardStyles from "./SettingsForm.module.css";
import styles from "./InvoiceScanSettingsForm.module.css";
import { MailboxFields, MailLogCard, testErrorText, useMailboxState } from "./MailboxSettingsFields";

// System → Fakturaskanning (admin). Like the e-invoice and freight forms the
// secrets are write-only: the API key and the mailbox password are never sent
// back, a blank field keeps the stored one and the Ta bort buttons remove it.

// The invoice box is the flat mail fields of the settings view.
function invoiceMailbox(s: InvoiceScanSettings): MailboxSettings {
  return {
    mailEnabled: s.mailEnabled,
    mailHost: s.mailHost,
    mailPort: s.mailPort,
    mailTls: s.mailTls,
    mailUser: s.mailUser,
    mailPasswordSet: s.mailPasswordSet,
    mailFolder: s.mailFolder,
    mailProcessedFolder: s.mailProcessedFolder,
    mailIntervalMinutes: s.mailIntervalMinutes,
    mailLastRunAt: s.mailLastRunAt,
    mailLastError: s.mailLastError,
  };
}

export function InvoiceScanSettingsForm({ initial }: { initial: InvoiceScanSettings }) {
  const [aiMode, setAiMode] = useState<InvoiceScanAiMode>(initial.aiMode);
  // Ordererkännanden: their own mode, the same key and model.
  const [ocAiMode, setOcAiMode] = useState<InvoiceScanAiMode>(initial.orderConfirmationAiMode);
  const [aiApiKey, setAiApiKey] = useState("");
  const [aiApiKeySet, setAiApiKeySet] = useState(initial.aiApiKeySet);
  const [aiModel, setAiModel] = useState<InvoiceScanAiModel>(initial.aiModel);
  const [poMatching, setPoMatching] = useState(initial.poMatching);
  const invMail = useMailboxState(invoiceMailbox(initial));
  const ocMail = useMailboxState(initial.orderConfirmationMail);

  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  const [aiTestNotice, setAiTestNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const [aiTesting, setAiTesting] = useState(false);

  // Last saved settings — the unsaved-changes guard compares against them.
  const [base, setBase] = useState(initial);
  const dirty =
    aiMode !== base.aiMode ||
    ocAiMode !== base.orderConfirmationAiMode ||
    aiApiKey !== "" ||
    aiModel !== base.aiModel ||
    poMatching !== base.poMatching ||
    invMail.dirty ||
    ocMail.dirty;
  useUnsavedGuard(dirty);

  function apply(updated: InvoiceScanSettings) {
    setBase(updated);
    setAiMode(updated.aiMode);
    setOcAiMode(updated.orderConfirmationAiMode);
    setAiApiKeySet(updated.aiApiKeySet);
    setAiModel(updated.aiModel);
    setPoMatching(updated.poMatching);
    invMail.apply(invoiceMailbox(updated));
    ocMail.apply(updated.orderConfirmationMail);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    const inv = invMail.buildBody();
    if ("error" in inv) {
      setError(inv.error);
      return;
    }
    // The confirmations' box is sent only when something in it changed.
    const oc = ocMail.dirty ? ocMail.buildBody() : null;
    if (oc && "error" in oc) {
      setError(`Ordererkännanden: ${oc.error}`);
      return;
    }
    setPending(true);
    try {
      const updated = await apiFetch<InvoiceScanSettings>("/api/v1/settings/invoice-scan", {
        method: "PATCH",
        body: JSON.stringify({
          aiMode,
          orderConfirmationAiMode: ocAiMode,
          // "" keeps the stored key / password.
          aiApiKey: aiApiKey.trim(),
          aiModel,
          poMatching,
          ...inv.body,
          ...(oc && "body" in oc ? { orderConfirmationMail: oc.body } : {}),
        }),
      });
      apply(updated);
      setAiApiKey("");
      setSaved(true);
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte spara inställningarna"));
    } finally {
      setPending(false);
    }
  }

  async function removeSecret(field: "aiApiKey" | "mailPassword" | "ocMailPassword") {
    if (!(await confirmDelete(field === "aiApiKey" ? "Ta bort den sparade API-nyckeln?" : "Ta bort det sparade lösenordet?"))) return;
    setError(null);
    try {
      const updated = await apiFetch<InvoiceScanSettings>("/api/v1/settings/invoice-scan", {
        method: "PATCH",
        body: JSON.stringify(
          field === "ocMailPassword" ? { orderConfirmationMail: { mailPassword: null } } : { [field]: null }
        ),
      });
      // Only the flags come from the answer: apply() would overwrite the
      // other, unsaved fields in the form.
      setAiApiKeySet(updated.aiApiKeySet);
      invMail.applyPasswordRemoved(invoiceMailbox(updated));
      ocMail.applyPasswordRemoved(updated.orderConfirmationMail);
      setBase((prev) => ({ ...prev, aiApiKeySet: updated.aiApiKeySet }));
    } catch (err) {
      setError(apiErrorMessage(err, field === "aiApiKey" ? "Kunde inte ta bort nyckeln" : "Kunde inte ta bort lösenordet"));
    }
  }

  async function testAi() {
    setAiTestNotice(null);
    setAiTesting(true);
    try {
      const res = await apiFetch<{ ok: boolean; model?: string }>("/api/v1/settings/invoice-scan/test-ai", {
        method: "POST",
        body: JSON.stringify({ ...(aiApiKey.trim() ? { apiKey: aiApiKey.trim() } : {}), model: aiModel }),
      });
      setAiTestNotice({ ok: true, text: `Anslutningen fungerar${res.model ? ` — modell: ${res.model}` : ""}.` });
    } catch (err) {
      setAiTestNotice({ ok: false, text: testErrorText(err, "Anslutningen misslyckades") });
    } finally {
      setAiTesting(false);
    }
  }

  return (
    <div className={styles.sections}>
      <div className={cardStyles.card}>
        <Form onSubmit={save}>
          <FormError>{error}</FormError>

          <div>
            <div className={cardStyles.label}>AI-tolkning</div>
            <div className={cardStyles.description}>
              Reglerna läser alltid PDF:ens textlager lokalt. AI-tolkning är ett tillägg som läser fakturor och
              ordererkännanden reglerna inte klarar, foton och inskannade PDF utan textlager. Fakturor och
              ordererkännanden har var sitt läge men samma modell och API-nyckel. Utan en API-nyckel lämnar ingen fil Nav.
            </div>
          </div>
          <FormRow>
            <Field label="Läge för fakturor" htmlFor="scanAiMode">
              <Select id="scanAiMode" value={aiMode} onChange={(e) => setAiMode(e.target.value as InvoiceScanAiMode)}>
                {(Object.keys(INVOICE_SCAN_AI_MODE_LABELS) as InvoiceScanAiMode[]).map((mode) => (
                  <option key={mode} value={mode}>
                    {INVOICE_SCAN_AI_MODE_LABELS[mode]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Läge för ordererkännanden" htmlFor="scanOcAiMode">
              <Select id="scanOcAiMode" value={ocAiMode} onChange={(e) => setOcAiMode(e.target.value as InvoiceScanAiMode)}>
                {(Object.keys(INVOICE_SCAN_AI_MODE_LABELS) as InvoiceScanAiMode[]).map((mode) => (
                  <option key={mode} value={mode}>
                    {INVOICE_SCAN_AI_MODE_LABELS[mode]}
                  </option>
                ))}
              </Select>
            </Field>
          </FormRow>
          <FormRow>
            <Field label="Modell" htmlFor="scanAiModel">
              <Select id="scanAiModel" value={aiModel} onChange={(e) => setAiModel(e.target.value as InvoiceScanAiModel)}>
                {(Object.keys(INVOICE_SCAN_AI_MODEL_LABELS) as InvoiceScanAiModel[]).map((model) => (
                  <option key={model} value={model}>
                    {INVOICE_SCAN_AI_MODEL_LABELS[model]}
                  </option>
                ))}
              </Select>
            </Field>
          </FormRow>
          <FormRow>
            <Field label="API-nyckel" htmlFor="scanAiKey">
              <Input
                id="scanAiKey"
                type="password"
                value={aiApiKey}
                onChange={(e) => {
                  setAiApiKey(e.target.value);
                  setAiTestNotice(null);
                }}
                placeholder={aiApiKeySet ? "Nyckel sparad" : ""}
                autoComplete="new-password"
              />
            </Field>
            <div className={styles.actionsRow}>
              <Button type="button" variant="secondary" disabled={aiTesting} onClick={testAi}>
                {aiTesting ? "Testar…" : "Testa anslutning"}
              </Button>
              {aiApiKeySet && (
                <Button type="button" variant="ghost" size="small" onClick={() => removeSecret("aiApiKey")}>
                  Ta bort nyckel
                </Button>
              )}
            </div>
          </FormRow>
          {aiTestNotice &&
            (aiTestNotice.ok ? <FormHint>{aiTestNotice.text}</FormHint> : <FormNotice>{aiTestNotice.text}</FormNotice>)}
          <FormHint>
            I läget Automatiskt när reglerna inte räcker tolkas fakturor från e-postlådan bara när avsändaren är känd —
            en leverantörs eller dess kontakters domän, eller en användares exakta adress — och e-postservern har
            verifierat avsändarens domän (DKIM eller DMARC godkänd). Andra brev väntar på knappen Tolka med AI. Högst 100
            automatiska AI-tolkningar görs per dag; därefter väntar fakturorna på knappen.
          </FormHint>
          <FormHint>
            Nyckeln är företagets egen nyckel hos Anthropic och visas aldrig här; lämna fältet tomt för att behålla den
            sparade. Testet sparar ingenting.
          </FormHint>
          <FormNotice>
            Det som skickas till AI-tjänsten (Anthropic) är fakturafilen och företagets namn och organisationsnummer —
            inget annat. Leverantörsregistret och inköpsordrarna lämnar aldrig Nav; leverantören och inköpsordern
            matchas lokalt på svaret. Inget skickas utan företagets egen API-nyckel, och inget skickas i läget Av.
          </FormNotice>

          <SectionHeading spaced>Inköpsorder</SectionHeading>
          <Field label="Matcha mot inköpsorder" htmlFor="scanPoMatching">
            <Toggle id="scanPoMatching" checked={poMatching} onChange={(e) => setPoMatching(e.target.checked)} />
          </Field>
          <FormHint>
            Med matchning föreslår tolkningen vilken inlevererad inköpsorder fakturan hör till och kopplar raderna till
            orderraderna. Av ger fria rader utan koppling.
          </FormHint>

          <SectionHeading spaced>E-postlåda för fakturor</SectionHeading>
          <FormHint>
            Nav kan läsa en IMAP-låda och lägga bifogade fakturor (PDF, och JPEG/PNG när brevet saknar PDF) i
            Fakturainkorgen, högst 10 bilagor per brev. Lästa brev flyttas till mappen för inlästa, som inte får vara
            samma mapp som den som läses. Använd en egen låda för fakturor.
          </FormHint>
          <MailboxFields
            state={invMail}
            idPrefix="scanMail"
            testPath="/api/v1/settings/invoice-scan/test-mail"
            onRemovePassword={() => void removeSecret("mailPassword")}
          />

          <SectionHeading spaced>E-postlåda för ordererkännanden</SectionHeading>
          <FormHint>
            Ordererkännanden som skickas hit läses in under Inköp → Ordererkännanden. Använd en egen adress (t.ex.
            order@…), inte fakturaadressen. Mappen för inlästa får inte vara samma mapp som den som läses.
          </FormHint>
          <MailboxFields
            state={ocMail}
            idPrefix="ocMail"
            testPath="/api/v1/settings/invoice-scan/order-confirmation-mail/test"
            onRemovePassword={() => void removeSecret("ocMailPassword")}
          />

          <FormActions>
            <Button type="submit" variant="primary" disabled={pending}>
              {pending ? "Sparar…" : "Spara"}
            </Button>
            {saved && <span className={cardStyles.saved}>Sparat</span>}
          </FormActions>
        </Form>
      </div>

      <MailLogCard title="Senast lästa brev (fakturor)" path="/api/v1/settings/invoice-scan/mail-log" linkBase="/inkop/fakturainkorg" linkLabel="Öppna faktura" />
      <MailLogCard
        title="Senast lästa brev (ordererkännanden)"
        path="/api/v1/settings/invoice-scan/order-confirmation-mail/log"
        linkBase="/inkop/ordererkannanden"
        linkLabel="Öppna ordererkännande"
      />
    </div>
  );
}
