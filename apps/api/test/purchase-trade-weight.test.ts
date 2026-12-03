import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db, suppliers, units } from "@navet/db";
import { articleTradeWeight } from "@navet/shared";
import { buildApp } from "../src/app.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";

// Inköpsraden i kg (material etapp 3): the IO card's rows carry the
// article's theoretical weight per base unit with the order supplier's
// handelsdensitet (supplier → material → physical), and the row dialog asks
// GET /articles/:id/trade-weight. Derived when read, never stored. Through the
// real app; all data made up.

const authService = createAuthService(createAuthRepository(db), "unused", createAuditRepository(db));
const PASSWORD = "correcthorsebattery";
const TABLES = sql`TRUNCATE purchase_order_rows, purchase_orders, material_supplier_densities, materials, suppliers, articles,
  audit_log, user_settings, users CASCADE`;

let app: ReturnType<typeof buildApp>;
let cookie: string;

beforeAll(async () => {
  app = buildApp(db);
  await app.ready();
});
beforeEach(async () => {
  await db.execute(TABLES);
  const email = `kg-${crypto.randomUUID()}@example.com`;
  await authService.createUser({ email, password: PASSWORD, name: "Inköparen", role: "admin" });
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PASSWORD } });
  expect(res.statusCode).toBe(200);
  cookie = `session=${res.cookies.find((c) => c.name === "session")!.value}`;
});
afterAll(async () => {
  await app.close();
  await db.execute(TABLES);
});

function call(method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: unknown) {
  return app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { cookie, origin: "http://localhost" },
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });
}

async function created<T = { id: string }>(method: "POST" | "PUT", url: string, payload: unknown): Promise<T> {
  const res = await call(method, url, payload);
  expect(res.statusCode, res.body).toBeLessThan(300);
  return res.json() as T;
}

async function unit(code: string, name: string) {
  await db.insert(units).values({ code, name }).onConflictDoNothing();
  const [row] = await db.select().from(units).where(eq(units.code, code));
  return row!;
}

async function supplier(number: string, name: string) {
  const [row] = await db.insert(suppliers).values({ supplierNumber: number, name }).returning();
  return row!;
}

describe("Inköpsraden i kg", () => {
  it("the rows carry the theoretical weight per base unit with the order supplier's handelsdensitet", async () => {
    const steel = await supplier("7101", "Exempel Stål AB");
    const other = await supplier("7102", "Annan Grossist AB");
    const stainless = await created("POST", "/materials", { name: "X5CrNi18-10", materialNumber: "1.4301", physicalDensity: 7.9, tradeDensity: 8 });
    const carbon = await created("POST", "/materials", { name: "S235JR", materialNumber: "1.0038", physicalDensity: 7.8 });
    // The steel supplier invoices 1.4301 with 7,93.
    await created("PUT", `/materials/${stainless.id}/suppliers/${steel.id}`, { tradeDensity: 7.93 });
    const metre = await unit("m", "Meter");
    const kilo = await unit("kg", "Kilogram");

    // Plåt 1,5 × 1000 × 2000 per st: 3 dm³ → 23,79 kg with 7,93.
    const sheet = await created("POST", "/articles", {
      name: "Rostfri plåt 1,5",
      type: "purchased",
      materialId: stainless.id,
      profile: { shape: "sheet", thickness: 1.5, width: 1000, length: 2000 },
    });
    // Rundrör 60,3 × 3,2 per m in S235JR without a handelsdensitet: the physical 7,8.
    const tube = await created("POST", "/articles", {
      name: "Rör 60,3 × 3,2",
      type: "purchased",
      unitId: metre.id,
      materialId: carbon.id,
      profile: { shape: "round_tube", outerDiameter: 60.3, wall: 3.2 },
    });
    // HEA 200 per st, 6 m long: the catalogue's 42,3 kg/m.
    const beam = await created("POST", "/articles", {
      name: "HEA 200 6 m",
      type: "purchased",
      weightPerMeter: 42.3,
      profile: { shape: "standard_profile", length: 6000 },
    });
    // No form, a form without length per st, and an article kept in kg: no weight.
    const bolt = await created("POST", "/articles", { name: "Bult M12", type: "purchased" });
    const bar = await created("POST", "/articles", {
      name: "Rundstång 20",
      type: "purchased",
      materialId: carbon.id,
      profile: { shape: "round_bar", diameter: 20 },
    });
    const byKg = await created("POST", "/articles", {
      name: "Plåt per kg",
      type: "purchased",
      unitId: kilo.id,
      materialId: stainless.id,
      profile: { shape: "sheet", thickness: 2, width: 1250 },
    });

    const order = await created("POST", "/purchase-orders", { supplierId: steel.id });
    for (const [article, quantity, unitPrice] of [
      [sheet, 10, 1100],
      [tube, 12, 45],
      [beam, 2, 2200],
      [bolt, 100, 3],
      [bar, 4, 90],
      [byKg, 50, 42],
    ] as const) {
      await created("POST", `/purchase-orders/${order.id}/rows`, { articleId: article.id, quantity, unitPrice, bumpRevision: false });
    }
    const rows = (await call("GET", `/purchase-orders/${order.id}/rows`)).json() as {
      articleId: string;
      tradeWeight: { kgPerBaseUnit: number; density: number | null; origin: string | null } | null;
    }[];
    const weightOf = (id: string) => rows.find((r) => r.articleId === id)!.tradeWeight;

    expect(weightOf(sheet.id)).toEqual({ kgPerBaseUnit: expect.closeTo(23.79, 6), density: 7.93, origin: "supplier" });
    expect(weightOf(tube.id)).toEqual({ kgPerBaseUnit: expect.closeTo((Math.PI * 3.2 * (60.3 - 3.2) * 7.8) / 1000, 9), density: 7.8, origin: "physical" });
    expect(weightOf(beam.id)).toEqual({ kgPerBaseUnit: expect.closeTo(253.8, 9), density: null, origin: null });
    expect(weightOf(bolt.id)).toBeNull();
    expect(weightOf(bar.id)).toBeNull();
    expect(weightOf(byKg.id)).toBeNull();

    // Another supplier: the material's own handelsdensitet.
    const dialog = await call("GET", `/articles/${sheet.id}/trade-weight?supplierId=${other.id}`);
    expect(dialog.statusCode).toBe(200);
    expect(dialog.json()).toEqual({ tradeWeight: { kgPerBaseUnit: expect.closeTo(24, 9), density: 8, origin: "material" } });
    expect((await call("GET", `/articles/${sheet.id}/trade-weight?supplierId=${steel.id}`)).json().tradeWeight.origin).toBe("supplier");
    expect((await call("GET", `/articles/${bolt.id}/trade-weight`)).json()).toEqual({ tradeWeight: null });
    expect((await call("GET", `/articles/${sheet.id}/trade-weight?supplierId=nope`)).statusCode).toBe(400);
    expect((await call("GET", `/articles/${sheet.id}/trade-weight?other=1`)).statusCode).toBe(400);

    // Derived when read: a new density shows on the order at once.
    await created("PUT", `/materials/${stainless.id}/suppliers/${steel.id}`, { tradeDensity: 8.1 });
    const again = (await call("GET", `/purchase-orders/${order.id}/rows`)).json() as typeof rows;
    expect(again.find((r) => r.articleId === sheet.id)!.tradeWeight).toMatchObject({ kgPerBaseUnit: expect.closeTo(24.3, 9), density: 8.1 });

    // The supplier's table on the article (Vikt per meter) wins over the
    // form × density — also on rows already ordered — and needs no density.
    expect((await call("PATCH", `/articles/${tube.id}`, { weightPerMeter: 4.6 })).statusCode).toBe(200);
    const own = (await call("GET", `/purchase-orders/${order.id}/rows`)).json() as typeof rows;
    expect(own.find((r) => r.articleId === tube.id)!.tradeWeight).toEqual({ kgPerBaseUnit: 4.6, density: null, origin: null });
    expect((await call("GET", `/articles/${tube.id}/trade-weight?supplierId=${steel.id}`)).json()).toEqual({
      tradeWeight: { kgPerBaseUnit: 4.6, density: null, origin: null },
    });
    expect((await call("PATCH", `/articles/${tube.id}`, { weightPerMeter: null })).statusCode).toBe(200);
    expect((await call("GET", `/articles/${tube.id}/trade-weight`)).json().tradeWeight).toMatchObject({ density: 7.8, origin: "physical" });
  });

  it("articleTradeWeight: the rule in one place", () => {
    const source = { physicalDensity: 7.9, tradeDensity: 8, supplierTradeDensity: null };
    const sheet = { shape: "sheet", thickness: 2, width: 1000, length: 2000 };
    expect(articleTradeWeight({ profile: sheet, weightPerMeter: null, baseUnitCode: "st", source })).toEqual({
      kgPerBaseUnit: 32,
      density: 8,
      origin: "material",
    });
    // Per m² the sheet is t × ρ; per m (strip off a coil) the running metre of its width.
    const strip = { shape: "sheet", thickness: 2, width: 1250 };
    expect(articleTradeWeight({ profile: strip, weightPerMeter: null, baseUnitCode: "m2", source })?.kgPerBaseUnit).toBe(16);
    expect(articleTradeWeight({ profile: strip, weightPerMeter: null, baseUnitCode: "m", source })?.kgPerBaseUnit).toBe(20);
    // Per st without a length: no piece to weigh.
    expect(articleTradeWeight({ profile: strip, weightPerMeter: null, baseUnitCode: "st", source })).toBeNull();
    expect(articleTradeWeight({ profile: sheet, weightPerMeter: null, baseUnitCode: "KG", source })).toBeNull();
    expect(articleTradeWeight({ profile: sheet, weightPerMeter: null, baseUnitCode: "förp", source })).toBeNull();
    expect(articleTradeWeight({ profile: null, weightPerMeter: 42.3, baseUnitCode: "m", source })).toBeNull();
    expect(articleTradeWeight({ profile: { shape: "sheet", thickness: 0, width: 1000 }, weightPerMeter: null, baseUnitCode: "m2", source })).toBeNull();
    expect(
      articleTradeWeight({ profile: sheet, weightPerMeter: null, baseUnitCode: "st", source: { physicalDensity: null, tradeDensity: null } })
    ).toBeNull();
    expect(articleTradeWeight({ profile: { shape: "standard_profile" }, weightPerMeter: 42.3, baseUnitCode: "m", source })).toEqual({
      kgPerBaseUnit: 42.3,
      density: null,
      origin: null,
    });
    // Any other form with a Vikt per meter: the supplier's table, over even
    // the supplier's own handelsdensitet, and without a density at all.
    const tube = { shape: "rect_tube", width: 120, height: 80, wall: 8, length: 6000 };
    const ownTable = { kgPerBaseUnit: 21.4, density: null, origin: null };
    expect(articleTradeWeight({ profile: tube, weightPerMeter: 21.4, baseUnitCode: "m", source: { ...source, supplierTradeDensity: 7.93 } })).toEqual(ownTable);
    expect(articleTradeWeight({ profile: tube, weightPerMeter: 21.4, baseUnitCode: "m", source: { physicalDensity: null, tradeDensity: null } })).toEqual(ownTable);
    expect(articleTradeWeight({ profile: tube, weightPerMeter: 21.4, baseUnitCode: "st", source })?.kgPerBaseUnit).toBeCloseTo(128.4, 9);
    // A sheet's kg/m runs over its width: 20 kg/m at 1250 mm is 16 kg/m².
    expect(articleTradeWeight({ profile: strip, weightPerMeter: 20, baseUnitCode: "m2", source })?.kgPerBaseUnit).toBe(16);
    // 0 is no figure: the density again.
    expect(articleTradeWeight({ profile: tube, weightPerMeter: 0, baseUnitCode: "m", source })).toMatchObject({ density: 8, origin: "material" });
  });
});
