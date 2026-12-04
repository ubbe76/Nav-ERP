import { describe, expect, it } from "vitest";
import { z } from "zod";
import * as shared from "@navet/shared";

// Talfält (TODO "gränser per fält", 2026-11-13): every number in a shared
// schema has an upper bound, so a number larger than its column is a 400
// validation-failed on the FIELD rather than Postgres 22003 (the global
// number-out-of-range net says which request, not which field). The bound
// is the column's — .max(numericMax(p, s)) / INT4_MAX / LEAD_TIME_DAYS_MAX
// (coerce.ts); the walker cannot see the column, only that a bound exists.
//
// Walked: every exported zod schema of @navet/shared, through objects,
// arrays, optional/nullable/default, preprocess/refine/transform, unions and
// records. Numbers inside the schemas below are never written to a column
// and are deliberately unbounded.
const UNBOUNDED_OK = new Set([
  // The send dialog's amount is only rendered into the mail text.
  "mailTextRequestSchema",
  // Fakturaskanning: the stored interpretation read back (decode), not a
  // body — the draft it becomes is written through the bounded LF schemas.
  "invoiceScanRowSchema",
  "invoiceScanResultSchema",
  // Ordererkännanden: the same — what is applied goes through the bounded
  // applyOrderConfirmationSchema.
  "orderConfirmationRowSchema",
  "orderConfirmationResultSchema",
]);
// Bounded by a refine the walker cannot read: one of 0, 6, 12 or 25 (isVatRate).
const BOUNDED_BY_REFINE = new Set<z.ZodType>([shared.vatRateSchema, shared.postingVatRateSchema]);

type Found = { schema: string; path: string };

// zod 4's internals: every schema has _zod.def with a `type`; a number's
// .max()/.lt()/.lte() is a "less_than" check (.int() adds a safeint format
// check, which is NOT the column's bound and does not count).
type Def = { type: string; checks?: { _zod: { def: { check: string } } }[] } & Record<string, unknown>;
const defOf = (schema: z.ZodType) => (schema as unknown as { _zod: { def: Def } })._zod.def;

function unboundedNumbers(schema: z.ZodType, name: string, path: string, seen: Set<z.ZodType>, out: Found[]) {
  if (seen.has(schema) || BOUNDED_BY_REFINE.has(schema)) return;
  seen.add(schema);
  const def = defOf(schema);
  switch (def.type) {
    case "number": {
      if (!(def.checks ?? []).some((c) => c._zod.def.check === "less_than")) out.push({ schema: name, path: path || "(root)" });
      return;
    }
    case "object":
      for (const [key, value] of Object.entries(def.shape as Record<string, z.ZodType>)) {
        unboundedNumbers(value, name, path ? `${path}.${key}` : key, seen, out);
      }
      return;
    case "array":
      return unboundedNumbers(def.element as z.ZodType, name, `${path}[]`, seen, out);
    case "optional":
    case "nullable":
    case "default":
    case "prefault":
    case "catch":
    case "readonly":
    case "nonoptional":
      return unboundedNumbers(def.innerType as z.ZodType, name, path, seen, out);
    case "pipe":
      unboundedNumbers(def.in as z.ZodType, name, path, seen, out);
      return unboundedNumbers(def.out as z.ZodType, name, path, seen, out);
    case "union":
      for (const option of def.options as z.ZodType[]) unboundedNumbers(option, name, path, seen, out);
      return;
    case "intersection":
      unboundedNumbers(def.left as z.ZodType, name, path, seen, out);
      return unboundedNumbers(def.right as z.ZodType, name, path, seen, out);
    case "record":
      return unboundedNumbers(def.valueType as z.ZodType, name, `${path}{}`, seen, out);
    case "tuple":
      (def.items as z.ZodType[]).forEach((item, i) => unboundedNumbers(item, name, `${path}[${i}]`, seen, out));
      if (def.rest) unboundedNumbers(def.rest as z.ZodType, name, `${path}[…]`, seen, out);
      return;
    default:
      return;
  }
}

describe("number fields in the shared schemas", () => {
  it("every number has an upper bound (the column's), outside the listed query schemas", () => {
    const found: Found[] = [];
    for (const [name, value] of Object.entries(shared)) {
      if (!(value instanceof z.ZodType) || UNBOUNDED_OK.has(name)) continue;
      unboundedNumbers(value, name, "", new Set(), found);
    }
    expect(found.map((f) => `${f.schema}: ${f.path}`)).toEqual([]);
  });

  it("the walker sees a bound behind blankSafe, nullable and a refine", () => {
    const found: Found[] = [];
    const schema = z.object({
      bounded: shared.blankSafe(z.coerce.number().max(shared.numericMax(14, 4))).nullable().optional(),
      refined: shared.blankSafe(z.coerce.number().max(1).refine((n) => n !== 0)),
      open: shared.blankSafe(z.coerce.number().nonnegative()).optional(),
      list: z.array(z.object({ n: z.number() })),
    });
    unboundedNumbers(schema, "probe", "", new Set(), found);
    expect(found.map((f) => f.path)).toEqual(["open", "list[].n"]);
  });

  it("numericStep is the column's smallest positive value", () => {
    expect(shared.numericStep(4)).toBe(0.0001);
    expect(shared.numericStep(2)).toBe(0.01);
    expect(shared.numericStep(6)).toBe(0.000001);
    expect(shared.numericMax(14, 4)).toBe(9_999_999_999.9999);
  });
});
