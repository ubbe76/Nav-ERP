import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { eq, inArray, sql } from "drizzle-orm";
import { db, permissionGroups, plugins, systemSettings } from "@navet/db";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createEinvoiceRepository } from "../src/modules/einvoice/repository/einvoice.repository.js";
import { createInvoiceScanRepository } from "../src/modules/purchase/repository/invoice-scan.repository.js";
import { createShippingRepository } from "../src/modules/shipping/repository/shipping.repository.js";
import { readExchangeRateSettings, writeExchangeRateSetting } from "../src/modules/system/repository/exchange-rates.js";
import { createPluginsRepository } from "../src/modules/system/repository/plugins.repository.js";
import {
  onUnreadableSecret,
  openSetting,
  sealStoredSecrets,
  SECRET_SETTING_KEYS,
  upsertSetting,
} from "../src/modules/system/repository/secret-settings.js";
import { createSystemRepository } from "../src/modules/system/repository/system.repository.js";
import { createSystemService } from "../src/modules/system/service/system.service.js";
import {
  isSealed,
  openSecret,
  parseSecretsKey,
  SEALED_PREFIX,
  sealSecret,
  SecretsKeyError,
  secretsKeyFingerprint,
} from "../src/modules/system/service/secret-box.js";
import { assertSecretsKey, resetSecretsKeyCache } from "../src/modules/system/service/secrets-key.js";

// Hemligheter i databasen (2026-11-30): API-nycklar, lösenord och
// webhook-hemligheter lagras krypterade med SECRETS_KEY. The pure box, the
// key's rules, every secret setting written through its module's real
// repository (sealed in the row, opened on read), the plugins' webhook
// secret, the sealing of plain values at start, a wrong key read as not set,
// and the guard that a new secret-like key in src is on the list. All values
// are made up.

const TEST_KEY = process.env.SECRETS_KEY!;
const OTHER_KEY = "a".repeat(64);
const PLAIN = "hemligt-varde-1234";

async function rawSetting(key: string): Promise<string | null> {
  const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, key));
  return row?.value ?? null;
}

const cleanup = () => db.delete(systemSettings).where(inArray(systemSettings.key, [...SECRET_SETTING_KEYS]));
const TRUNCATE_PLUGINS = sql`TRUNCATE plugin_deliveries, plugin_events, plugins CASCADE`;

beforeEach(async () => {
  await cleanup();
  await db.execute(TRUNCATE_PLUGINS);
});
afterEach(() => {
  process.env.SECRETS_KEY = TEST_KEY;
  resetSecretsKeyCache();
  onUnreadableSecret(() => {});
});
afterAll(async () => {
  await cleanup();
  await db.execute(TRUNCATE_PLUGINS);
  await db.execute(sql`DELETE FROM permission_groups WHERE code LIKE 'SEC%'`);
});

describe("the secret box", () => {
  const key = parseSecretsKey(TEST_KEY);

  it("seals with AES-256-GCM and a fresh IV, and opens only with the same key and place", () => {
    const a = sealSecret(key, PLAIN, "system_settings:smtp_password");
    const b = sealSecret(key, PLAIN, "system_settings:smtp_password");
    expect(a.startsWith(SEALED_PREFIX)).toBe(true);
    expect(a).not.toBe(b);
    expect(a).not.toContain(PLAIN);
    expect(openSecret(key, a, "system_settings:smtp_password")).toBe(PLAIN);
    expect(openSecret(key, a, "system_settings:freight_api_key")).toBeNull();
    expect(openSecret(parseSecretsKey(OTHER_KEY), a, "system_settings:smtp_password")).toBeNull();
    const tampered = a.slice(0, -2) + (a.endsWith("A") ? "BB" : "AA");
    expect(openSecret(key, tampered, "system_settings:smtp_password")).toBeNull();
    expect(openSecret(key, SEALED_PREFIX + "kort", "system_settings:smtp_password")).toBeNull();
  });

  it("returns a value stored before encryption as it is, and keeps unicode", () => {
    expect(isSealed(PLAIN)).toBe(false);
    expect(openSecret(key, PLAIN, "x")).toBe(PLAIN);
    expect(openSecret(key, sealSecret(key, "lösen åäö 🔑", "x"), "x")).toBe("lösen åäö 🔑");
  });

  it("takes a key of 64 hexadecimal characters and gives a short fingerprint, never the key", () => {
    expect(() => parseSecretsKey("abc")).toThrow(SecretsKeyError);
    expect(() => parseSecretsKey("z".repeat(64))).toThrow(SecretsKeyError);
    expect(parseSecretsKey(` ${TEST_KEY}\n`)).toHaveLength(32);
    const fingerprint = secretsKeyFingerprint(key);
    expect(fingerprint).toMatch(/^[0-9a-f]{8}$/);
    expect(TEST_KEY).not.toContain(fingerprint);
  });

  it("stops the start in production without a key, and uses the development key outside it", () => {
    // process.env.NODE_ENV is typed read-only.
    const env = process.env as Record<string, string | undefined>;
    const nodeEnv = env.NODE_ENV;
    try {
      delete process.env.SECRETS_KEY;
      env.NODE_ENV = "production";
      resetSecretsKeyCache();
      expect(() => assertSecretsKey()).toThrow(/SECRETS_KEY saknas/);
      env.NODE_ENV = "development";
      resetSecretsKeyCache();
      expect(assertSecretsKey().development).toBe(true);
      process.env.SECRETS_KEY = "inte-hex";
      resetSecretsKeyCache();
      expect(() => assertSecretsKey()).toThrow(/64 hexadecimala tecken/);
    } finally {
      env.NODE_ENV = nodeEnv;
    }
  });
});

describe("secret settings in the database", () => {
  it("lists every secret-looking setting key in src (a new one must be added to SECRET_SETTING_KEYS)", () => {
    // Snake-case literals that name a password, key, secret or token. The
    // ones below are not stored secrets.
    const notSecrets = new Set([
      "freight_nshift_api_key_id", // nShift's key id — an identifier, the secret is apart
      "max_tokens", // the Claude API's parameter
      "plugin_secret_rotated", // an audit action
    ]);
    const found = new Set<string>();
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (path.endsWith(".ts")) {
          for (const m of readFileSync(path, "utf8").matchAll(/"([a-z0-9]+_[a-z0-9_]*(?:password|api_key|apikey|secret|token|passphrase|private_key)[a-z0-9_]*)"/g)) {
            found.add(m[1]!);
          }
        }
      }
    };
    walk(join(__dirname, "../src"));
    const unlisted = [...found].filter((k) => !notSecrets.has(k) && !(SECRET_SETTING_KEYS as readonly string[]).includes(k));
    expect(unlisted).toEqual([]);
  });

  it("seals every secret through its module's own repository and opens it on read", async () => {
    const writes: [string, () => Promise<void>, () => Promise<string | null>][] = [
      ["smtp_password", () => createSystemRepository(db).writeSettings((w) => w.setSetting("smtp_password", PLAIN)), () => createSystemRepository(db).getSetting("smtp_password")],
      ["einvoice_api_key", () => createEinvoiceRepository(db).setSetting("einvoice_api_key", PLAIN), async () => (await createEinvoiceRepository(db).readSettings()).get("einvoice_api_key") ?? null],
      ["einvoice_webhook_secret", () => createEinvoiceRepository(db).setSetting("einvoice_webhook_secret", PLAIN), async () => (await createEinvoiceRepository(db).readSettings()).get("einvoice_webhook_secret") ?? null],
      ["invoice_scan_ai_api_key", () => createInvoiceScanRepository(db).setSetting("invoice_scan_ai_api_key", PLAIN), async () => (await createInvoiceScanRepository(db).readSettings()).get("invoice_scan_ai_api_key") ?? null],
      ["invoice_scan_mail_password", () => createInvoiceScanRepository(db).setSetting("invoice_scan_mail_password", PLAIN), async () => (await createInvoiceScanRepository(db).readSettings()).get("invoice_scan_mail_password") ?? null],
      ["invoice_scan_oc_mail_password", () => createInvoiceScanRepository(db).setSetting("invoice_scan_oc_mail_password", PLAIN), async () => (await createInvoiceScanRepository(db).readSettings()).get("invoice_scan_oc_mail_password") ?? null],
      ["freight_api_key", () => createShippingRepository(db).setSetting("freight_api_key", PLAIN), async () => (await createShippingRepository(db).readFreightSettings()).get("freight_api_key") ?? null],
      ["freight_nshift_api_secret", () => createShippingRepository(db).setSetting("freight_nshift_api_secret", PLAIN), async () => (await createShippingRepository(db).readFreightSettings()).get("freight_nshift_api_secret") ?? null],
      ["freight_shipmondo_api_key", () => createShippingRepository(db).setSetting("freight_shipmondo_api_key", PLAIN), async () => (await createShippingRepository(db).readFreightSettings()).get("freight_shipmondo_api_key") ?? null],
      ["riksbank_api_key", () => writeExchangeRateSetting(db, "riksbank_api_key", PLAIN), async () => (await readExchangeRateSettings(db)).get("riksbank_api_key") ?? null],
    ];
    expect(writes.map(([key]) => key).sort()).toEqual([...SECRET_SETTING_KEYS].sort());
    for (const [key, write, read] of writes) {
      await write();
      const raw = (await rawSetting(key))!;
      expect(isSealed(raw), key).toBe(true);
      expect(raw, key).not.toContain(PLAIN);
      expect(await read(), key).toBe(PLAIN);
    }
    // A setting that is not a secret is stored as it is.
    await upsertSetting(db, "smtp_host", "smtp.navkund.example");
    expect(await rawSetting("smtp_host")).toBe("smtp.navkund.example");
    await db.delete(systemSettings).where(eq(systemSettings.key, "smtp_host"));
  });

  it("gives the SMTP password to the mail transport opened, and the settings view says it is set", async () => {
    const service = createSystemService(createSystemRepository(db));
    await upsertSetting(db, "smtp_host", "smtp.navkund.example");
    await upsertSetting(db, "smtp_password", PLAIN);
    expect((await service.getSmtpConfig())!.password).toBe(PLAIN);
    expect((await service.getSettings()).smtpPasswordSet).toBe(true);
    await db.delete(systemSettings).where(eq(systemSettings.key, "smtp_host"));
  });

  it("reads a secret sealed with another key as not set, logs only its name, and never overwrites it at start", async () => {
    const logged: string[] = [];
    onUnreadableSecret((place) => logged.push(place));
    await upsertSetting(db, "invoice_scan_ai_api_key", PLAIN);
    await upsertSetting(db, "smtp_password", PLAIN);
    const sealed = (await rawSetting("invoice_scan_ai_api_key"))!;

    process.env.SECRETS_KEY = OTHER_KEY;
    resetSecretsKeyCache();
    expect((await createInvoiceScanRepository(db).readSettings()).has("invoice_scan_ai_api_key")).toBe(false);
    expect(await createSystemRepository(db).getSetting("smtp_password")).toBeNull();
    expect(await createSystemService(createSystemRepository(db)).getSettings()).toMatchObject({ smtpPasswordSet: false });
    expect(logged).toContain("invoice_scan_ai_api_key");
    expect(logged.join(" ")).not.toContain(PLAIN);
    await sealStoredSecrets(db);
    expect(await rawSetting("invoice_scan_ai_api_key")).toBe(sealed);

    // The right key again: nothing was lost.
    process.env.SECRETS_KEY = TEST_KEY;
    resetSecretsKeyCache();
    expect(openSetting("invoice_scan_ai_api_key", await rawSetting("invoice_scan_ai_api_key"))).toBe(PLAIN);
  });

  it("seals the secrets stored in plain text at start, once, and leaves the other settings alone", async () => {
    await db.insert(systemSettings).values([
      { key: "smtp_password", value: PLAIN },
      { key: "freight_api_key", value: "sendify-nyckel" },
      { key: "riksbank_api_key", value: "" },
    ]);
    const plugin = await insertPlugin("klartext-hemlighet");
    expect(await sealStoredSecrets(db)).toEqual({ settings: 2, plugins: 1 });
    expect(isSealed((await rawSetting("smtp_password"))!)).toBe(true);
    expect(await rawSetting("riksbank_api_key")).toBe("");
    expect(await createSystemRepository(db).getSetting("smtp_password")).toBe(PLAIN);
    const [row] = await db.select({ secret: plugins.webhookSecret }).from(plugins).where(eq(plugins.id, plugin));
    expect(isSealed(row!.secret)).toBe(true);
    expect((await createPluginsRepository(db).get(plugin))!.plugin.webhookSecret).toBe("klartext-hemlighet");
    expect(await sealStoredSecrets(db)).toEqual({ settings: 0, plugins: 0 });
  });
});

describe("the plugins' webhook secret", () => {
  it("is sealed when written and opened for signing", async () => {
    const id = await insertPlugin("forsta-hemlighet");
    const repo = createPluginsRepository(db);
    const rotated = await repo.setWebhookSecret(id, "ny-hemlighet-9876");
    expect(rotated!.webhookSecret).toBe("ny-hemlighet-9876");
    const [row] = await db.select({ secret: plugins.webhookSecret }).from(plugins).where(eq(plugins.id, id));
    expect(isSealed(row!.secret)).toBe(true);
    expect(row!.secret).not.toContain("ny-hemlighet");
    expect((await repo.get(id))!.plugin.webhookSecret).toBe("ny-hemlighet-9876");
    expect((await repo.listActive()).map((p) => p.plugin.webhookSecret)).toEqual(["ny-hemlighet-9876"]);
  });
});

// A plugin row written as before 0.8.33 (plain secret); the repository's own
// install path seals (setWebhookSecret above, insert in the plugin tests).
async function insertPlugin(secret: string): Promise<string> {
  const user = await createAuthRepository(db).create({ email: `plugin-${crypto.randomUUID()}@example.com`, passwordHash: "x", name: "Tillägg", role: "user" });
  const [group] = await db.insert(permissionGroups).values({ code: `SEC${crypto.randomUUID().slice(0, 6)}`, name: "Tillägg", permissions: [] }).returning();
  const [row] = await db
    .insert(plugins)
    .values({
      key: `prov-${crypto.randomUUID().slice(0, 8)}`,
      name: "Provtillägg",
      baseUrl: "https://tillagg.example",
      manifest: { name: "Provtillägg", version: "1.0.0" },
      userId: user.id,
      permissionGroupId: group!.id,
      apiKeyHash: crypto.randomUUID().replace(/-/g, "").padEnd(64, "0"),
      apiKeyPrefix: "nav_prov",
      webhookSecret: secret,
    })
    .returning({ id: plugins.id });
  return row!.id;
}
