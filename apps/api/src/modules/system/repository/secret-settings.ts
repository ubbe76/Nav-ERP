import { eq, inArray, like, not } from "drizzle-orm";
import { plugins, systemSettings, type Db, type Tx } from "@navet/db";
import { isSealed, openSecret, sealSecret } from "../service/secret-box.js";
import { secretsKey } from "../service/secrets-key.js";

// Hemligheter i system_settings och plugins.webhook_secret, krypterade i
// databasen (secret-box.ts). EN lista över vilka inställningar som är
// hemliga, EN skrivväg (upsertSetting) och EN läsväg (openSetting /
// openSettingRows) — varje modulrepository som läser eller skriver en
// inställning går genom dem, så en ny hemlighet är en rad i listan.
// secret-settings.test.ts underkänner en hemlighetsliknande nyckel i src som
// inte står här, och kontrollerar att varje nyckel lagras krypterad.

export const SECRET_SETTING_KEYS = [
  "smtp_password",
  "einvoice_api_key",
  "einvoice_webhook_secret",
  "invoice_scan_ai_api_key",
  "invoice_scan_mail_password",
  "invoice_scan_oc_mail_password",
  "freight_api_key",
  "freight_nshift_api_secret",
  "freight_shipmondo_api_key",
  "riksbank_api_key",
] as const;

const SECRET_KEYS: ReadonlySet<string> = new Set(SECRET_SETTING_KEYS);

export function isSecretSetting(key: string): boolean {
  return SECRET_KEYS.has(key);
}

const settingContext = (key: string) => `system_settings:${key}`;
const PLUGIN_SECRET_CONTEXT = "plugins:webhook_secret";

// A secret that does not open (another SECRETS_KEY) is read as not set — the
// page then shows it as missing and the administrator enters it again. The
// server log gets the key's name once per process, never a value.
const reported = new Set<string>();
let report: (place: string) => void = (place) => {
  console.warn(`[secrets] ${place} kunde inte dekrypteras med SECRETS_KEY — läses som inte satt`);
};
export function onUnreadableSecret(fn: (place: string) => void): void {
  report = fn;
}
function unreadable(place: string): null {
  if (!reported.has(place)) {
    reported.add(place);
    report(place);
  }
  return null;
}

// --- system_settings ---

export function storedSettingValue(key: string, value: string): string {
  return isSecretSetting(key) && value !== "" ? sealSecret(secretsKey(), value, settingContext(key)) : value;
}

export function openSetting(key: string, stored: string | null | undefined): string | null {
  if (stored === null || stored === undefined) return null;
  if (!isSecretSetting(key)) return stored;
  return openSecret(secretsKey(), stored, settingContext(key)) ?? unreadable(key);
}

// Rows read with a select on system_settings as a Map — an unreadable secret
// is left out (= not set).
export function openSettingRows(rows: { key: string; value: string }[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const row of rows) {
    const value = openSetting(row.key, row.value);
    if (value !== null) map.set(row.key, value);
  }
  return map;
}

// THE upsert of a system setting: a secret is sealed before it is written.
export async function upsertSetting(executor: Db | Tx, key: string, value: string): Promise<void> {
  const stored = storedSettingValue(key, value);
  await executor.insert(systemSettings).values({ key, value: stored }).onConflictDoUpdate({ target: systemSettings.key, set: { value: stored } });
}

// --- plugins.webhook_secret ---

export function sealPluginSecret(secret: string): string {
  return sealSecret(secretsKey(), secret, PLUGIN_SECRET_CONTEXT);
}

// The plugin row with its secret opened. An unreadable secret becomes "" —
// the deliveries then fail their signature check at the receiver, and Byt
// hemlighet on the plugin card gives a new one.
export function openPluginSecret<T extends { webhookSecret: string }>(row: T): T {
  const secret = openSecret(secretsKey(), row.webhookSecret, PLUGIN_SECRET_CONTEXT);
  return { ...row, webhookSecret: secret ?? unreadable("plugins.webhook_secret") ?? "" };
}

// --- At start: seal what is still stored in plain text ---

// Secrets saved before encryption (or restored from an older dump) are
// sealed once, in one transaction, when the API starts (server.ts). Values
// already sealed are left as they are — even when they do not open with
// this key, so a wrong SECRETS_KEY never destroys them.
export async function sealStoredSecrets(db: Db): Promise<{ settings: number; plugins: number }> {
  return db.transaction(async (tx) => {
    let settingCount = 0;
    const rows = await tx
      .select()
      .from(systemSettings)
      .where(inArray(systemSettings.key, [...SECRET_SETTING_KEYS]))
      .for("update");
    for (const row of rows) {
      if (row.value === "" || isSealed(row.value)) continue;
      await tx.update(systemSettings).set({ value: storedSettingValue(row.key, row.value) }).where(eq(systemSettings.key, row.key));
      settingCount++;
    }
    const pluginRows = await tx
      .select({ id: plugins.id, webhookSecret: plugins.webhookSecret })
      .from(plugins)
      .where(not(like(plugins.webhookSecret, "nav-sealed:%")))
      .for("update");
    for (const row of pluginRows) {
      await tx.update(plugins).set({ webhookSecret: sealPluginSecret(row.webhookSecret) }).where(eq(plugins.id, row.id));
    }
    return { settings: settingCount, plugins: pluginRows.length };
  });
}
