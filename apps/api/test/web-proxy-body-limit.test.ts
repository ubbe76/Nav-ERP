import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// The web passes /api/v1 on to the API through a Next rewrite, and Next cuts
// every request body it passes on at experimental.proxyClientMaxBodySize
// (10 MB by default): a 15 MB drawing reached the API truncated and the
// upload ended in a bare 500 instead of the API's own 413. The web's limit
// must stay above the API's largest ones.
const require = createRequire(import.meta.url);
const nextConfig = require("../../web/next.config.js") as { experimental?: { proxyClientMaxBodySize?: string | number } };
const api = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

function bytes(limit: string | number | undefined): number {
  if (typeof limit === "number") return limit;
  const m = /^(\d+)\s*(kb|mb|gb)$/i.exec(limit ?? "");
  if (!m) throw new Error(`unreadable size ${String(limit)}`);
  return Number(m[1]) * 1024 ** { kb: 1, mb: 2, gb: 3 }[m[2]!.toLowerCase() as "kb" | "mb" | "gb"];
}

// "NAME = 64 * 1024 * 1024" → 67108864
function constant(source: string, name: string): number {
  const m = new RegExp(`${name} = ([\\d\\s*]+);`).exec(source);
  if (!m) throw new Error(`${name} not found`);
  return m[1]!.split("*").reduce((product, factor) => product * Number(factor.trim()), 1);
}

describe("webbens gräns för anropens storlek", () => {
  const limit = bytes(nextConfig.experimental?.proxyClientMaxBodySize);

  it("is set, above Next's 10 MB default", () => {
    expect(limit).toBeGreaterThan(10 * 1024 * 1024);
  });

  it("lets the API's own limits answer (20 MB per file, the import batch)", () => {
    const perFile = constant(api("modules/manufacturing/routes/manufacturing.routes.ts"), "MAX_OPERATION_FILE_BYTES");
    const importBatch = constant(api("modules/import/routes/import.routes.ts"), "IMPORT_BATCH_BODY_LIMIT");
    expect(perFile).toBe(20 * 1024 * 1024);
    // A file at the API's limit plus the multipart framing, and a whole
    // import batch, both reach the API.
    expect(limit).toBeGreaterThan(perFile + 1024 * 1024);
    expect(limit).toBeGreaterThan(importBatch);
  });
});
