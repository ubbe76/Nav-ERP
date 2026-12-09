import { createArticleSchema, createRoutingOperationSchema, createWorkCenterSchema } from "@navet/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { z } from "zod";
import { sql } from "drizzle-orm";
import { db, permissionGroups, suppliers } from "@navet/db";
import { buildApp } from "../src/app.js";
import { createArticleRepository } from "../src/modules/article/repository/article.repository.js";
import { createArticleService } from "../src/modules/article/service/article.service.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { createManufacturingRepository } from "../src/modules/manufacturing/repository/manufacturing.repository.js";
import { createManufacturingService } from "../src/modules/manufacturing/service/manufacturing.service.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";
import type { WorkCenterOperation } from "../../web/lib/types";
import { parsed } from "./helpers/parsed.js";
import { expectXlsxMatchesCsv } from "./helpers/read-xlsx.js";
import { testArticleService, testDocumentPdfService } from "./helpers/services.js";

// Resursens operationer i beredningen (the user 2026-12-09): GET
// /work-centers/:id/routing-operations lists every routing operation the
// resource is the ordinarie or an alternativ resurs of, with the times the
// resource runs it with — an alternative's own, else the ordinarie's.

const PASSWORD = "correcthorsebattery";
const articleService = createArticleService(createArticleRepository(db));
const authService = createAuthService(createAuthRepository(db), "unused", createAuditRepository(db));
const mfgService = createManufacturingService(createManufacturingRepository(db), testDocumentPdfService, testArticleService, undefined as never);

const TRUNCATE = sql`TRUNCATE routing_operation_alternatives, routing_operations, work_centers, production_groups, bom_components, articles, suppliers, audit_log, user_settings, users CASCADE`;
const DELETE_GROUPS = sql`DELETE FROM permission_groups WHERE code LIKE 'WCOP%'`;

let app: ReturnType<typeof buildApp>;
beforeAll(async () => {
  app = buildApp();
  await app.ready();
});
beforeEach(async () => {
  await db.execute(TRUNCATE);
  await db.execute(DELETE_GROUPS);
});
afterAll(async () => {
  await app.close();
  await db.execute(TRUNCATE);
  await db.execute(DELETE_GROUPS);
});

async function login(email: string) {
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PASSWORD } });
  expect(res.statusCode).toBe(200);
  return `session=${res.cookies.find((c) => c.name === "session")!.value}`;
}
async function adminCookie() {
  const email = `admin-${crypto.randomUUID()}@example.com`;
  await authService.createUser({ email, password: PASSWORD, name: "Admin", role: "admin" });
  return login(email);
}
async function userCookie(permissions: string[]) {
  const [group] = await db
    .insert(permissionGroups)
    .values({ code: `WCOP${crypto.randomUUID().slice(0, 6)}`, name: "Op", permissions })
    .returning();
  const email = `user-${crypto.randomUUID()}@example.com`;
  await authService.createUser({ email, password: PASSWORD, name: "Användare", role: "user", permissionGroupId: group!.id });
  return login(email);
}
const get = (cookie: string, url: string) => app.inject({ url: `/api/v1${url}`, headers: { cookie } });
async function operationsOf(cookie: string, workCenterId: string, query = ""): Promise<{ rows: WorkCenterOperation[]; total: number }> {
  const res = await get(cookie, `/work-centers/${workCenterId}/routing-operations${query}`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

// Svets (100), Kap (200), a legoresurs (900). Article A: op 10 "Svetsning"
// on Svets with Kap as alternativ 1 (own ställtid 5, stycktid som
// ordinarie) and Laser as alternativ 2; op 20 "Kapning" on Kap. Article B
// (inactive): op 10 "Kalkylkap" on Kap, Kalkyl. Article C: op 10
// "Förzinkning" on the legoresurs with prices.
async function world() {
  const suffix = crypto.randomUUID().slice(0, 6);
  const [supplier] = await db.insert(suppliers).values({ supplierNumber: `L-${suffix}`, name: "Zink AB" }).returning();
  const svets = await mfgService.createWorkCenter(parsed(createWorkCenterSchema, { code: "100", name: "Svets", active: true }));
  const kap = await mfgService.createWorkCenter(parsed(createWorkCenterSchema, { code: "200", name: "Kap", active: true }));
  const laser = await mfgService.createWorkCenter(parsed(createWorkCenterSchema, { code: "300", name: "Laser", active: true }));
  const lego = await mfgService.createWorkCenter(
    parsed(createWorkCenterSchema, { code: "900", name: "Förzinkning", type: "subcontract", supplierId: supplier!.id, active: true })
  );
  const article = (number: string, active = true) =>
    articleService.createArticle(parsed(createArticleSchema, { articleNumber: `${number}-${suffix}`, name: `Artikel ${number}`, type: "manufactured", active }));
  const a = await article("A");
  const b = await article("B", false);
  const c = await article("C");
  const op = (articleId: string, input: z.input<typeof createRoutingOperationSchema>) => mfgService.createRoutingOperation(articleId, parsed(createRoutingOperationSchema, input));
  await op(a.id, {
    sequenceNo: 10,
    description: "Svetsning",
    workCenterId: svets.id,
    setupTime: 30,
    runTimePerUnit: 2.5,
    alternatives: [{ workCenterId: kap.id, setupTime: 5 }, { workCenterId: laser.id }],
  });
  await op(a.id, { sequenceNo: 20, description: "Kapning", workCenterId: kap.id, setupTime: 10, runTimePerUnit: 0.5, timeUnit: "seconds_per_unit" });
  await op(b.id, { sequenceNo: 10, description: "Kalkylkap", workCenterId: kap.id, setupTime: 15, runTimePerUnit: 1, costingOnly: true });
  await op(c.id, { sequenceNo: 10, description: "Förzinkning", workCenterId: lego.id, setupTime: 0, runTimePerUnit: 0, setupPrice: 450, transportPrice: 200, unitPrice: 12.5 });
  return { svets, kap, laser, lego, a, b, c, suffix };
}

describe("GET /work-centers/:id/routing-operations", () => {
  it("lists the operations the resource is the ordinarie or an alternative of, with the times it runs them with", async () => {
    const w = await world();
    const cookie = await adminCookie();
    const kap = await operationsOf(cookie, w.kap.id);
    expect(kap.total).toBe(3);
    expect(
      kap.rows.map((r) => [r.articleNumber, r.sequenceNo, r.description, r.role, r.rank, Number(r.setupTime), Number(r.runTimePerUnit), r.setupFromOrdinary, r.runFromOrdinary])
    ).toEqual([
      [w.a.articleNumber, 10, "Svetsning", "alternative", 1, 5, 2.5, false, true],
      [w.a.articleNumber, 20, "Kapning", "ordinary", null, 10, 0.5, true, true],
      [w.b.articleNumber, 10, "Kalkylkap", "ordinary", null, 15, 1, true, true],
    ]);
    expect(kap.rows[0]).toMatchObject({ ordinaryWorkCenterCode: "100", ordinaryWorkCenterName: "Svets" });
    expect(kap.rows[1]).toMatchObject({ timeUnit: "seconds_per_unit", articleActive: true, costingOnly: false });
    expect(kap.rows[2]).toMatchObject({ articleActive: false, costingOnly: true });

    // Laser runs op 10 entirely som ordinarie; Svets has only its own row.
    const laser = await operationsOf(cookie, w.laser.id);
    expect(laser.rows.map((r) => [r.role, r.rank, Number(r.setupTime), r.setupFromOrdinary, r.runFromOrdinary])).toEqual([["alternative", 2, 30, true, true]]);
    expect((await operationsOf(cookie, w.svets.id)).rows.map((r) => [r.sequenceNo, r.role])).toEqual([[10, "ordinary"]]);
  });

  it("filters on role, active articles and search, and sorts", async () => {
    const w = await world();
    const cookie = await adminCookie();
    const keys = async (query: string) => (await operationsOf(cookie, w.kap.id, query)).rows.map((r) => `${r.articleNumber}:${r.sequenceNo}`);
    expect(await keys("?role=ordinary")).toEqual([`${w.a.articleNumber}:20`, `${w.b.articleNumber}:10`]);
    expect(await keys("?role=alternative")).toEqual([`${w.a.articleNumber}:10`]);
    expect(await keys("?activeOnly=true")).toEqual([`${w.a.articleNumber}:10`, `${w.a.articleNumber}:20`]);
    expect(await keys("?search=kalkyl")).toEqual([`${w.b.articleNumber}:10`]);
    expect(await keys(`?search=B-${w.suffix}`)).toEqual([`${w.b.articleNumber}:10`]);
    expect(await keys("?sort=-setupTime")).toEqual([`${w.b.articleNumber}:10`, `${w.a.articleNumber}:20`, `${w.a.articleNumber}:10`]);
    expect(await keys("?sort=role")).toEqual([`${w.a.articleNumber}:10`, `${w.a.articleNumber}:20`, `${w.b.articleNumber}:10`]);
    expect((await operationsOf(cookie, w.kap.id, "?limit=2&offset=2")).rows).toHaveLength(1);
    expect((await get(cookie, `/work-centers/${w.kap.id}/routing-operations?role=nope`)).statusCode).toBe(400);
  });

  it("gives a legoresurs's operations with supplier and prices", async () => {
    const w = await world();
    const cookie = await adminCookie();
    const lego = await operationsOf(cookie, w.lego.id);
    expect(lego.rows).toHaveLength(1);
    expect(lego.rows[0]).toMatchObject({ description: "Förzinkning", role: "ordinary", subcontractSupplierName: "Zink AB" });
    expect([lego.rows[0]!.setupPrice, lego.rows[0]!.transportPrice, lego.rows[0]!.unitPrice].map(Number)).toEqual([450, 200, 12.5]);
  });

  it("is 404 for an unknown resource and 400 for a malformed id", async () => {
    const cookie = await adminCookie();
    expect((await get(cookie, `/work-centers/${crypto.randomUUID()}/routing-operations`)).statusCode).toBe(404);
    expect((await get(cookie, "/work-centers/nope/routing-operations")).statusCode).toBe(400);
  });

  it("exports the list as CSV and Excel", async () => {
    const w = await world();
    const cookie = await adminCookie();
    const csv = await get(cookie, `/work-centers/${w.kap.id}/routing-operations/csv`);
    expect(csv.statusCode).toBe(200);
    const lines = csv.body.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toBe(
      "Artikelnummer;Benämning;Artikelstatus;Operation;Beskrivning;Roll;Ordinarie resurs;Ställtid (min);Tid/enhet (min/st);Cykeltid (min/st);Kalkyl;Öppna TO;Leverantör;Ställpris;Transportkostnad;Styckpris"
    );
    expect(lines[1]).toBe(`${w.a.articleNumber};Artikel A;Aktiv;10;Svetsning;Alternativ 1;100 Svets;5;2,5;;Nej;0;;;;`);
    expect(lines[3]).toBe(`${w.b.articleNumber};Artikel B;Inaktiv;10;Kalkylkap;Ordinarie;;15;1;;Ja;0;;;;`);
    const xlsx = await get(cookie, `/work-centers/${w.kap.id}/routing-operations/xlsx`);
    expect(xlsx.statusCode).toBe(200);
    await expectXlsxMatchesCsv(xlsx.rawPayload, csv.body);
    const lego = await get(cookie, `/work-centers/${w.lego.id}/routing-operations/csv`);
    expect(lego.body).toContain(";0;Zink AB;450,00;200,00;12,5");
  });

  it("is an office read like the resource register", async () => {
    const w = await world();
    expect((await get(await userCookie(["inkop"]), `/work-centers/${w.kap.id}/routing-operations`)).statusCode).toBe(200);
    expect((await get(await userCookie(["tillverkningsorder_las"]), `/work-centers/${w.kap.id}/routing-operations`)).statusCode).toBe(403);
  });
});
