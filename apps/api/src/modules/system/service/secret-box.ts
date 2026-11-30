import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

// Hemligheter i databasen (2026-11-30, användarens val): API-nycklar,
// lösenord och webhook-hemligheter lagras krypterade med AES-256-GCM under
// SECRETS_KEY ur .env, så att en databasdump eller säkerhetskopia ensam inte
// räcker för att läsa dem. Pure: no DB, no env (secrets-key.ts reads it).
//
// Stored form: "nav-sealed:v1:" + base64url(iv[12] | tag[16] | ciphertext).
// The additional authenticated data is the value's place (`context`, e.g.
// "system_settings:smtp_password"), so a sealed value copied to another key
// does not open there.

export const SEALED_PREFIX = "nav-sealed:v1:";
const IV_BYTES = 12;
const TAG_BYTES = 16;

export function isSealed(stored: string): boolean {
  return stored.startsWith(SEALED_PREFIX);
}

export function sealSecret(key: Buffer, plaintext: string, context: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return SEALED_PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

// The plaintext, or null when the value is sealed but does not open with this
// key and context (another SECRETS_KEY, a damaged value). A value without the
// prefix is a secret stored before encryption and is returned as it is — the
// API seals those at start (sealStoredSecrets), and a restored old dump keeps
// working until then.
export function openSecret(key: Buffer, stored: string, context: string): string | null {
  if (!isSealed(stored)) return stored;
  const raw = Buffer.from(stored.slice(SEALED_PREFIX.length), "base64url");
  if (raw.length < IV_BYTES + TAG_BYTES) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, IV_BYTES));
    decipher.setAAD(Buffer.from(context, "utf8"));
    decipher.setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    return Buffer.concat([decipher.update(raw.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

// SECRETS_KEY is 64 hexadecimal characters (32 bytes, `openssl rand -hex 32`).
export const SECRETS_KEY_TEXT =
  "SECRETS_KEY måste vara 64 hexadecimala tecken (32 byte) — generera med `openssl rand -hex 32` och lägg i .env";

export class SecretsKeyError extends Error {
  constructor(message: string = SECRETS_KEY_TEXT) {
    super(message);
    this.name = "SecretsKeyError";
  }
}

export function parseSecretsKey(text: string): Buffer {
  const trimmed = text.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(trimmed)) throw new SecretsKeyError();
  return Buffer.from(trimmed, "hex");
}

// A short, non-secret fingerprint of the key (the first 8 hex characters of
// its SHA-256) — for the server log, so two installations can see whether
// they run with the same key without printing it.
export function secretsKeyFingerprint(key: Buffer): string {
  return createHash("sha256").update(key).digest("hex").slice(0, 8);
}
