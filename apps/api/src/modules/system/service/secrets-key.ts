import { createHash } from "node:crypto";
import { parseSecretsKey, SecretsKeyError, secretsKeyFingerprint } from "./secret-box.js";

// The key the stored secrets are sealed with: SECRETS_KEY in .env (passed to
// the api container by docker-compose.yml, which refuses to start without
// it). In production (NODE_ENV=production) a missing key stops the server at
// start (server.ts, assertSecretsKey); `npm run dev` without one uses a fixed
// development key, like JWT_SECRET's development fallback. The test suite
// sets its own key in test/setup.ts.

const DEV_KEY = createHash("sha256").update("nav-erp development secrets key — never for production").digest();

let cached: Buffer | null = null;

export function secretsKey(): Buffer {
  if (cached) return cached;
  const text = process.env.SECRETS_KEY;
  if (text !== undefined && text.trim() !== "") {
    cached = parseSecretsKey(text);
  } else if (process.env.NODE_ENV === "production") {
    throw new SecretsKeyError(
      "SECRETS_KEY saknas — generera en nyckel med `openssl rand -hex 32`, lägg den i .env och spara en kopia på ett säkert ställe utanför servern"
    );
  } else {
    cached = DEV_KEY;
  }
  return cached;
}

// Called by server.ts before anything is read: an invalid or (in production)
// missing key stops the start with the Swedish instruction, instead of the
// first secret failing later.
export function assertSecretsKey(): { fingerprint: string; development: boolean } {
  const key = secretsKey();
  return { fingerprint: secretsKeyFingerprint(key), development: key === DEV_KEY };
}

// Tests only: forget the cached key so the next secretsKey() reads
// process.env.SECRETS_KEY again (the wrong-key tests).
export function resetSecretsKeyCache(): void {
  cached = null;
}
