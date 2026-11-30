"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "../ui/Button";
import { Field, Input, Select, Toggle } from "../ui/Field";
import { FormError, FormHint, FormNotice, FormRow } from "../ui/Form";
import { SectionHeading } from "../ui/SectionHeading";
import { StatusPill } from "../ui/StatusPill";
import { Table } from "../ui/Table";
import { ApiError, apiFetch } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import { formatStockholmDateTime } from "../../lib/date";
import {
  INVOICE_SCAN_MAIL_OUTCOME_LABELS,
  INVOICE_SCAN_MAIL_OUTCOME_PILL,
  type InvoiceScanMailLogRow,
  type MailboxSettings,
} from "../../lib/invoiceScan";
import cardStyles from "./SettingsForm.module.css";
import styles from "./InvoiceScanSettingsForm.module.css";

// One IMAP mailbox's fields, test button and log — used for the invoice box and
// the ordererkännanden box of System → Fakturaskanning. State lives in
// useMailboxState so the parent form can keep ONE Spara and one dirty check.

// A test route that the API of this version does not have yet answers 404.
export function testErrorText(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.status === 404 && !err.code) {
    return "Testet finns inte i den här versionen av Nav.";
  }
  return apiErrorMessage(err, fallback);
}

// Mapp and Mapp för inlästa must differ (the API refuses it too, 400
// invoice-scan-mail-folders-equal) — compared as the API does: level by
// level, trimmed, case-insensitive.
export const FOLDERS_EQUAL_TEXT = "Mapp för inlästa får inte vara samma mapp som den som läses.";
function sameFolder(a: string, b: string): boolean {
  const canon = (path: string) =>
    path
      .split("/")
      .map((part) => part.trim().toLowerCase())
      .filter((part) => part !== "")
      .join("/");
  return canon(a) === canon(b);
}

export function useMailboxState(initial: MailboxSettings) {
  const [enabled, setEnabled] = useState(initial.mailEnabled);
  const [host, setHost] = useState(initial.mailHost ?? "");
  const [port, setPort] = useState(String(initial.mailPort));
  const [tls, setTls] = useState(initial.mailTls);
  const [user, setUser] = useState(initial.mailUser ?? "");
  const [password, setPassword] = useState("");
  const [passwordSet, setPasswordSet] = useState(initial.mailPasswordSet);
  const [folder, setFolder] = useState(initial.mailFolder);
  const [processedFolder, setProcessedFolder] = useState(initial.mailProcessedFolder);
  const [interval, setIntervalText] = useState(String(initial.mailIntervalMinutes));
  const [lastRunAt, setLastRunAt] = useState(initial.mailLastRunAt);
  const [lastError, setLastError] = useState(initial.mailLastError);
  const [base, setBase] = useState(initial);
  const [testNotice, setTestNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const [testing, setTesting] = useState(false);

  const dirty =
    enabled !== base.mailEnabled ||
    host !== (base.mailHost ?? "") ||
    port !== String(base.mailPort) ||
    tls !== base.mailTls ||
    user !== (base.mailUser ?? "") ||
    password !== "" ||
    folder !== base.mailFolder ||
    processedFolder !== base.mailProcessedFolder ||
    interval !== String(base.mailIntervalMinutes);

  function apply(updated: MailboxSettings) {
    setBase(updated);
    setEnabled(updated.mailEnabled);
    setHost(updated.mailHost ?? "");
    setPort(String(updated.mailPort));
    setTls(updated.mailTls);
    setUser(updated.mailUser ?? "");
    setPassword("");
    setPasswordSet(updated.mailPasswordSet);
    setFolder(updated.mailFolder);
    setProcessedFolder(updated.mailProcessedFolder);
    setIntervalText(String(updated.mailIntervalMinutes));
    setLastRunAt(updated.mailLastRunAt);
    setLastError(updated.mailLastError);
  }

  // Only the flags come from a password removal: apply() would overwrite the
  // other, unsaved fields in the form.
  function applyPasswordRemoved(updated: MailboxSettings) {
    setPasswordSet(updated.mailPasswordSet);
    setLastError(updated.mailLastError);
    setBase((prev) => ({ ...prev, mailPasswordSet: updated.mailPasswordSet, mailLastError: updated.mailLastError }));
  }

  // The port follows Anslutning while it is the other choice's standard port
  // (993 ↔ 143); a port of its own stays.
  function changeTls(next: boolean) {
    setTls(next);
    if (next && port.trim() === "143") setPort("993");
    if (!next && port.trim() === "993") setPort("143");
  }

  // Validated request fields (same names as the API's top-level mail fields).
  function buildBody(): { error: string } | { body: Record<string, unknown> } {
    const portNumber = Number(port);
    if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
      return { error: "Porten måste vara ett heltal mellan 1 och 65535" };
    }
    const minutes = Number(interval);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60) {
      return { error: "Intervallet måste vara ett heltal mellan 1 och 60 minuter" };
    }
    if (sameFolder(folder, processedFolder)) return { error: FOLDERS_EQUAL_TEXT };
    return {
      body: {
        mailEnabled: enabled,
        mailHost: host.trim() || null,
        mailPort: portNumber,
        mailTls: tls,
        mailUser: user.trim() || null,
        // "" keeps the stored password.
        mailPassword: password,
        mailFolder: folder.trim() || undefined,
        mailProcessedFolder: processedFolder.trim() || undefined,
        mailIntervalMinutes: minutes,
      },
    };
  }

  async function test(path: string) {
    setTestNotice(null);
    if (sameFolder(folder, processedFolder)) {
      setTestNotice({ ok: false, text: FOLDERS_EQUAL_TEXT });
      return;
    }
    setTesting(true);
    try {
      const res = await apiFetch<{ ok: boolean; unseen: number; processedFolderExists: boolean }>(path, {
        method: "POST",
        body: JSON.stringify({
          mailHost: host.trim() || null,
          mailPort: Number(port),
          mailTls: tls,
          mailUser: user.trim() || null,
          // Blank = the stored password.
          ...(password ? { mailPassword: password } : {}),
          mailFolder: folder.trim() || undefined,
          mailProcessedFolder: processedFolder.trim() || undefined,
        }),
      });
      const unseen = `${res.unseen} ${res.unseen === 1 ? "oläst brev" : "olästa brev"} i ${folder}`;
      const processed = res.processedFolderExists
        ? `Mappen ${processedFolder} finns.`
        : `Mappen ${processedFolder} skapas vid första körningen.`;
      setTestNotice({ ok: true, text: `Anslutningen fungerar — ${unseen}. ${processed}` });
    } catch (err) {
      setTestNotice({ ok: false, text: testErrorText(err, "Anslutningen misslyckades") });
    } finally {
      setTesting(false);
    }
  }

  return {
    enabled, setEnabled, host, setHost, port, setPort, tls, changeTls, user, setUser,
    password, setPassword, passwordSet, folder, setFolder, processedFolder, setProcessedFolder,
    interval, setIntervalText, lastRunAt, lastError, testNotice, testing,
    dirty, apply, applyPasswordRemoved, buildBody, test,
  };
}

export type MailboxState = ReturnType<typeof useMailboxState>;

export function MailboxFields({
  state: m,
  idPrefix,
  testPath,
  onRemovePassword,
}: {
  state: MailboxState;
  idPrefix: string;
  testPath: string;
  onRemovePassword: () => void;
}) {
  const id = (name: string) => `${idPrefix}${name}`;
  return (
    <>
      <FormRow>
        <Field label="Aktiverad" htmlFor={id("Enabled")}>
          <Toggle id={id("Enabled")} checked={m.enabled} onChange={(e) => m.setEnabled(e.target.checked)} />
        </Field>
      </FormRow>
      <FormRow>
        <Field label="Server" htmlFor={id("Host")}>
          <Input id={id("Host")} value={m.host} maxLength={255} placeholder="imap.example.se" onChange={(e) => m.setHost(e.target.value)} />
        </Field>
        <Field label="Port" htmlFor={id("Port")}>
          <Input id={id("Port")} type="number" size="xs" min="1" max="65535" step="1" value={m.port} onChange={(e) => m.setPort(e.target.value)} />
        </Field>
        <Field label="Anslutning" htmlFor={id("Tls")}>
          <Select id={id("Tls")} value={m.tls ? "ssl" : "starttls"} onChange={(e) => m.changeTls(e.target.value === "ssl")}>
            <option value="ssl">SSL/TLS (port 993)</option>
            <option value="starttls">STARTTLS (port 143)</option>
          </Select>
        </Field>
      </FormRow>
      <FormHint>
        SSL/TLS krypterar från början och är det som många e-postleverantörer kallar SSL. Med STARTTLS måste servern
        slå på krypteringen — en server som inte gör det får aldrig lösenordet i klartext. Hos ett webbhotell är
        servernamnet ofta leverantörens eget, inte er domän.
      </FormHint>
      <FormRow>
        <Field label="Användare" htmlFor={id("User")}>
          <Input id={id("User")} value={m.user} maxLength={320} autoComplete="off" onChange={(e) => m.setUser(e.target.value)} />
        </Field>
        <Field label="Lösenord" htmlFor={id("Password")}>
          <Input
            id={id("Password")}
            type="password"
            value={m.password}
            onChange={(e) => m.setPassword(e.target.value)}
            placeholder={m.passwordSet ? "Lösenord sparat" : ""}
            autoComplete="new-password"
          />
        </Field>
      </FormRow>
      {m.passwordSet && (
        <FormHint>
          Byter du server eller användare måste lösenordet skrivas in igen — det sparade lösenordet skickas aldrig till
          en annan server eller användare.
        </FormHint>
      )}
      {m.passwordSet && (
        <div>
          <Button type="button" variant="ghost" size="small" onClick={onRemovePassword}>
            Ta bort lösenord
          </Button>
        </div>
      )}
      <FormRow>
        <Field label="Mapp" htmlFor={id("Folder")}>
          <Input id={id("Folder")} value={m.folder} maxLength={200} onChange={(e) => m.setFolder(e.target.value)} />
        </Field>
        <Field label="Mapp för inlästa" htmlFor={id("Processed")}>
          <Input id={id("Processed")} value={m.processedFolder} maxLength={200} onChange={(e) => m.setProcessedFolder(e.target.value)} />
        </Field>
      </FormRow>
      <FormRow>
        <Field label="Intervall (minuter)" htmlFor={id("Interval")}>
          <Input id={id("Interval")} type="number" size="xs" min="1" max="60" step="1" value={m.interval} onChange={(e) => m.setIntervalText(e.target.value)} />
        </Field>
        <div className={styles.actionsRow}>
          <Button type="button" variant="secondary" disabled={m.testing} onClick={() => void m.test(testPath)}>
            {m.testing ? "Testar…" : "Testa anslutning"}
          </Button>
        </div>
      </FormRow>
      {m.testNotice && (m.testNotice.ok ? <FormHint>{m.testNotice.text}</FormHint> : <FormNotice>{m.testNotice.text}</FormNotice>)}
      <FormHint>
        {m.lastRunAt ? `Senaste körning: ${formatStockholmDateTime(m.lastRunAt)}` : "E-postlådan har inte lästs ännu"}
      </FormHint>
      {m.lastError && <FormNotice>Senaste körningen misslyckades: {m.lastError}</FormNotice>}
    </>
  );
}

export function MailLogCard({
  path,
  linkBase,
  linkLabel,
  title,
}: {
  path: string;
  // Where a row's scanIds lead, e.g. "/inkop/fakturainkorg".
  linkBase: string;
  // "Öppna faktura" / "Öppna ordererkännande".
  linkLabel: string;
  title: string;
}) {
  const [rows, setRows] = useState<InvoiceScanMailLogRow[] | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "unavailable" | "error">("loading");

  async function load() {
    setState("loading");
    try {
      const res = await apiFetch<{ rows: InvoiceScanMailLogRow[] }>(`${path}?limit=50`);
      setRows(res.rows);
      setState("ok");
    } catch (err) {
      // The log route is built after the settings; an older API answers 404.
      setState(err instanceof ApiError && err.status === 404 && !err.code ? "unavailable" : "error");
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  return (
    <div className={cardStyles.card} style={{ maxWidth: "none" }}>
      <SectionHeading
        actions={
          <Button type="button" variant="secondary" size="small" disabled={state === "loading"} onClick={() => void load()}>
            Uppdatera
          </Button>
        }
      >
        {title}
      </SectionHeading>
      {state === "loading" && <FormHint>Hämtar loggen…</FormHint>}
      {state === "unavailable" && <FormHint>Loggen över lästa brev finns inte i den här versionen av Nav.</FormHint>}
      {state === "error" && <FormError>Kunde inte hämta loggen</FormError>}
      {state === "ok" && rows && (
        <div className={styles.logTable}>
          <Table<InvoiceScanMailLogRow>
            columns={[
              { key: "runAt", label: "Körd", width: "150px" },
              { key: "emailFrom", label: "Avsändare", width: "minmax(0, 1fr)" },
              { key: "emailSubject", label: "Ämne", width: "minmax(0, 1.2fr)" },
              { key: "outcome", label: "Resultat", width: "minmax(130px, 0.8fr)" },
              { key: "detail", label: "Detalj", width: "minmax(0, 1fr)" },
            ]}
            rows={rows}
            emptyText="Inga brev har lästs ännu"
            renderCell={(row, key) => {
              switch (key) {
                case "runAt":
                  return formatStockholmDateTime(row.runAt);
                case "emailFrom":
                  return <span className={styles.logCell}>{row.emailFrom ?? "–"}</span>;
                case "emailSubject":
                  return <span className={styles.logCell}>{row.emailSubject ?? "–"}</span>;
                case "outcome":
                  return (
                    <StatusPill
                      status={INVOICE_SCAN_MAIL_OUTCOME_PILL[row.outcome]}
                      label={INVOICE_SCAN_MAIL_OUTCOME_LABELS[row.outcome]}
                      compact
                    />
                  );
                case "detail":
                  return (
                    <span className={styles.logCell}>
                      {row.detail ?? ""}
                      {row.scanIds.map((id, i) => (
                        <span key={id}>
                          {row.detail || i > 0 ? " " : ""}
                          <Link href={`${linkBase}/${id}`}>
                            {row.scanIds.length > 1 ? `${linkLabel} ${i + 1}` : linkLabel}
                          </Link>
                        </span>
                      ))}
                      {!row.detail && row.scanIds.length === 0 ? "–" : ""}
                    </span>
                  );
                default:
                  return null;
              }
            }}
          />
        </div>
      )}
    </div>
  );
}
