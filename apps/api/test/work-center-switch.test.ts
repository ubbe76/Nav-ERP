import { createArticleSchema, createRoutingOperationSchema, createWorkCenterSchema } from "@navet/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { z } from "zod";
import { and, eq, sql } from "drizzle-orm";
import { auditLog, db, employees, moOperations, permissionGroups, routingOperations, stampSessions, suppliers, workCenters } from "@navet/db";
import { buildApp } from "../src/app.js";
import { createArticleRepository } from "../src/modules/article/repository/article.repository.js";
import { createArticleService } from "../src/modules/article/service/article.service.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { createManufacturingRepository } from "../src/modules/manufacturing/repository/manufacturing.repository.js";
import { createManufacturingService } from "../src/modules/manufacturing/service/manufacturing.service.js";
import {
  operationSwitchRole,
  supplierFollowsSwitch,
  workCenterSwitchProblem,
  type SwitchResource,
} from "../src/modules/manufacturing/service/work-center-switch.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";
import { parsed } from "./helpers/parsed.js";
import { testArticleService, testDocumentPdfService } from "./helpers/services.js";
import { waitForLockWaiter } from "./helpers/year-end.js";

// Byt resurs i beredningen (Resursens operationer, the user 2026-12-09):
// POST /work-centers/:id/routing-operations/switch moves the chosen routing
// operations from the page's resource to another — the ordinarie where the
// resource is the ordinarie, the alternative where it is an alternative —
// in one transaction, or refuses with every operation that cannot move.

const PASSWORD = "correcthorsebattery";
const articleService = createArticleService(createArticleRepository(db));
const authService = createAuthService(createAuthRepository(db), "unused", createAuditRepository(db));
const mfgService = createManufacturingService(createManufacturingRepository(db), testDocumentPdfService, testArticleService, undefined as never);

const TRUNCATE = sql`TRUNCATE stamp_sessions, mo_operation_resources, mo_operations, manufacturing_orders, employees, routing_operation_alternatives, routing_operations, work_centers, production_groups, bom_components, articles, suppliers, audit_log, user_settings, users CASCADE`;
const DELETE_GROUPS = sql`DELETE FROM permission_groups WHERE code LIKE 'WCSW%'`;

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
    .values({ code: `WCSW${crypto.randomUUID().slice(0, 6)}`, name: "Byt", permissions })
    .returning();
  const email = `user-${crypto.randomUUID()}@example.com`;
  await authService.createUser({ email, password: PASSWORD, name: "Användare", role: "user", permissionGroupId: group!.id });
  return login(email);
}
const switchOn = (cookie: string, fromId: string, payload: Record<string, unknown>) =>
  app.inject({ method: "POST", url: `/api/v1/work-centers/${fromId}/routing-operations/switch`, headers: { cookie }, payload });

// Svets (100), Kap (200), Laser (300), Bock (400, personal), Gammal (500,
// inactive); legoresurser Förzinkning (900, Zink AB), Lackering (910, Färg
// AB) and Blästring (920, no supplier). Article A: op 10 on Svets with Kap as
// alternativ 1 (own ställtid 5) and Laser as alternativ 2; op 20 on Kap.
// Article B: op 10 on Kap, Kalkyl. Article C: op 10 on Förzinkning with
// prices (supplier from the resource), op 20 on Förzinkning bought from
// Annan AB (chosen for the operation).
async function world() {
  const suffix = crypto.randomUUID().slice(0, 6);
  const [zink] = await db.insert(suppliers).values({ supplierNumber: `Z-${suffix}`, name: "Zink AB" }).returning();
  const [farg] = await db.insert(suppliers).values({ supplierNumber: `F-${suffix}`, name: "Färg AB" }).returning();
  const [annan] = await db.insert(suppliers).values({ supplierNumber: `A-${suffix}`, name: "Annan AB" }).returning();
  const center = (input: z.input<typeof createWorkCenterSchema>) => mfgService.createWorkCenter(parsed(createWorkCenterSchema, input));
  const svets = await center({ code: "100", name: "Svets", active: true });
  const kap = await center({ code: "200", name: "Kap", active: true });
  const laser = await center({ code: "300", name: "Laser", active: true });
  const bock = await center({ code: "400", name: "Bock", type: "personnel", active: true });
  const gammal = await center({ code: "500", name: "Gammal", active: false });
  const lego = await center({ code: "900", name: "Förzinkning", type: "subcontract", supplierId: zink!.id, active: true });
  const lack = await center({ code: "910", name: "Lackering", type: "subcontract", supplierId: farg!.id, active: true });
  const blast = await center({ code: "920", name: "Blästring", type: "subcontract", active: true });
  const article = (number: string) =>
    articleService.createArticle(parsed(createArticleSchema, { articleNumber: `${number}-${suffix}`, name: `Artikel ${number}`, type: "manufactured" }));
  const a = await article("A");
  const b = await article("B");
  const c = await article("C");
  const op = (articleId: string, input: z.input<typeof createRoutingOperationSchema>) =>
    mfgService.createRoutingOperation(articleId, parsed(createRoutingOperationSchema, input));
  const a10 = await op(a.id, {
    sequenceNo: 10,
    workCenterId: svets.id,
    setupTime: 30,
    runTimePerUnit: 2.5,
    alternatives: [{ workCenterId: kap.id, setupTime: 5 }, { workCenterId: laser.id }],
  });
  const a20 = await op(a.id, { sequenceNo: 20, workCenterId: kap.id, setupTime: 10, runTimePerUnit: 0.5 });
  const b10 = await op(b.id, { sequenceNo: 10, workCenterId: kap.id, setupTime: 15, runTimePerUnit: 1, costingOnly: true });
  const c10 = await op(c.id, { sequenceNo: 10, workCenterId: lego.id, setupTime: 0, runTimePerUnit: 0, setupPrice: 450, transportPrice: 200, unitPrice: 12.5 });
  const c20 = await op(c.id, { sequenceNo: 20, workCenterId: lego.id, setupTime: 0, runTimePerUnit: 0, subcontractSupplierId: annan!.id, unitPrice: 3 });
  return { zink: zink!, farg: farg!, annan: annan!, svets, kap, laser, bock, gammal, lego, lack, blast, a, b, c, a10, a20, b10, c10, c20 };
}

async function routing(articleId: string) {
  return (await mfgService.listRoutingOperations(articleId)).map((o) => ({
    sequenceNo: o.sequenceNo,
    workCenterId: o.workCenterId,
    setupTime: Number(o.setupTime),
    runTimePerUnit: Number(o.runTimePerUnit),
    alternatives: o.alternatives.map((x) => [x.code, x.rank, x.setupTime === null ? null : Number(x.setupTime), x.runTimePerUnit]),
  }));
}

describe("the rules (work-center-switch.ts)", () => {
  const res = (code: string, type = "machine", active = true, supplierId: string | null = null): SwitchResource => ({
    id: `id-${code}`,
    code,
    type,
    active,
    supplierId,
  });

  it("refuses the same resource, an inactive one and a change of kind", () => {
    expect(workCenterSwitchProblem(res("100"), res("100"))).toBe("Välj en annan resurs än 100");
    expect(workCenterSwitchProblem(res("100"), res("200", "machine", false))).toBe("Resurs 200 är inaktiv");
    expect(workCenterSwitchProblem(res("100"), res("900", "subcontract"))).toMatch(/^Resurs 900 är en legoresurs/);
    expect(workCenterSwitchProblem(res("900", "subcontract"), res("100"))).toMatch(/^Resurs 100 är ingen legoresurs/);
    expect(workCenterSwitchProblem(res("100"), res("400", "personnel"))).toBeNull();
    expect(workCenterSwitchProblem(res("900", "subcontract"), res("910", "subcontract"))).toBeNull();
  });

  it("finds where the resource sits on an operation, or why it cannot move", () => {
    const from = res("200");
    const to = res("400");
    expect(operationSwitchRole({ workCenterId: from.id, alternativeWorkCenterIds: [] }, from, to)).toEqual({ role: "ordinary" });
    expect(operationSwitchRole({ workCenterId: "x", alternativeWorkCenterIds: [from.id] }, from, to)).toEqual({ role: "alternative" });
    expect(operationSwitchRole({ workCenterId: from.id, alternativeWorkCenterIds: [to.id] }, from, to)).toEqual({
      problem: "Resurs 400 är redan alternativ på operationen — byt på artikelkortet",
    });
    expect(operationSwitchRole({ workCenterId: to.id, alternativeWorkCenterIds: [from.id] }, from, to)).toEqual({
      problem: "Resurs 400 är redan operationens ordinarie resurs — ta bort 200 ur alternativen på artikelkortet",
    });
    expect(operationSwitchRole({ workCenterId: "x", alternativeWorkCenterIds: [from.id, to.id] }, from, to)).toEqual({
      problem: "Resurs 400 är redan alternativ på operationen — ta bort 200 ur alternativen på artikelkortet",
    });
    expect(operationSwitchRole({ workCenterId: "x", alternativeWorkCenterIds: [] }, from, to)).toEqual({
      problem: "Operationen använder inte längre resurs 200",
    });
  });

  it("lets a lego operation's supplier follow only when it was the old resource's own or none", () => {
    const from = res("900", "subcontract", true, "zink");
    const to = res("910", "subcontract", true, "farg");
    expect(supplierFollowsSwitch("zink", from, to)).toBe(true);
    expect(supplierFollowsSwitch(null, from, to)).toBe(true);
    expect(supplierFollowsSwitch("annan", from, to)).toBe(false);
    expect(supplierFollowsSwitch("zink", from, res("920", "subcontract"))).toBe(false);
    expect(supplierFollowsSwitch(null, res("100"), res("200"))).toBe(false);
  });
});

describe("POST /work-centers/:id/routing-operations/switch", () => {
  it("moves the ordinarie and the alternative, keeping times and rank, and logs it on the resource", async () => {
    const w = await world();
    const cookie = await adminCookie();
    const res = await switchOn(cookie, w.kap.id, { toWorkCenterId: w.bock.id, operationIds: [w.a10.id, w.a20.id, w.b10.id] });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      switched: [
        { operationId: w.a10.id, articleNumber: w.a.articleNumber, sequenceNo: 10, role: "alternative" },
        { operationId: w.a20.id, articleNumber: w.a.articleNumber, sequenceNo: 20, role: "ordinary" },
        { operationId: w.b10.id, articleNumber: w.b.articleNumber, sequenceNo: 10, role: "ordinary" },
      ],
      skipped: [],
      orders: null,
    });

    expect(await routing(w.a.id)).toEqual([
      // Bock takes Kap's place as alternativ 1 with Kap's own ställtid.
      { sequenceNo: 10, workCenterId: w.svets.id, setupTime: 30, runTimePerUnit: 2.5, alternatives: [["400", 1, 5, null], ["300", 2, null, null]] },
      { sequenceNo: 20, workCenterId: w.bock.id, setupTime: 10, runTimePerUnit: 0.5, alternatives: [] },
    ]);
    expect((await routing(w.b.id))[0]).toMatchObject({ workCenterId: w.bock.id, setupTime: 15 });

    const kapList = await app.inject({ url: `/api/v1/work-centers/${w.kap.id}/routing-operations`, headers: { cookie } });
    expect(kapList.json().total).toBe(0);

    const [entry] = await db.select().from(auditLog).where(and(eq(auditLog.entityType, "work_center"), eq(auditLog.action, "routing_switched")));
    expect(entry).toMatchObject({
      entityId: "200",
      detail: {
        before: { workCenterCode: "200" },
        after: { workCenterCode: "400" },
        operations: [`${w.a.articleNumber} op 10 (alternativ)`, `${w.a.articleNumber} op 20`, `${w.b.articleNumber} op 10`],
      },
    });
    expect(entry!.userId).not.toBeNull();
  });

  it("refuses the whole switch with each operation that cannot move, and moves the rest when asked", async () => {
    const w = await world();
    const cookie = await adminCookie();
    const unknown = "11111111-1111-4111-8111-111111111111";
    // To Laser: Laser is already alternativ 2 on A op 10; Svets's op is not
    // Kap's; an unknown operation.
    const payload = { toWorkCenterId: w.laser.id, operationIds: [w.a10.id, w.a20.id, w.c10.id, unknown] };
    const refused = await switchOn(cookie, w.kap.id, payload);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({
      code: "work-center-switch-blocked",
      error: "3 operationer kan inte byta resurs",
      problems: [
        { operationId: w.a10.id, articleNumber: w.a.articleNumber, sequenceNo: 10, reason: "Resurs 300 är redan alternativ på operationen — ta bort 200 ur alternativen på artikelkortet" },
        { operationId: w.c10.id, articleNumber: w.c.articleNumber, sequenceNo: 10, reason: "Operationen använder inte längre resurs 200" },
        { operationId: unknown, articleNumber: null, sequenceNo: null, reason: "Operationen finns inte längre" },
      ],
    });
    // Nothing moved.
    expect((await routing(w.a.id))[1]!.workCenterId).toBe(w.kap.id);
    expect(await db.select().from(auditLog).where(eq(auditLog.action, "routing_switched"))).toHaveLength(0);

    const moved = await switchOn(cookie, w.kap.id, { ...payload, skipBlocked: true });
    expect(moved.statusCode, moved.body).toBe(200);
    expect(moved.json().switched.map((o: { operationId: string }) => o.operationId)).toEqual([w.a20.id]);
    expect(moved.json().skipped).toHaveLength(3);
    expect(await routing(w.a.id)).toMatchObject([
      { workCenterId: w.svets.id, alternatives: [["200", 1, 5, null], ["300", 2, null, null]] },
      { workCenterId: w.laser.id },
    ]);
    const [entry] = await db.select().from(auditLog).where(eq(auditLog.action, "routing_switched"));
    expect(entry!.detail).toMatchObject({ operations: [`${w.a.articleNumber} op 20`], skipped: 3 });
  });

  it("refuses an ordinarie whose target is its alternative, and an alternative whose target is the ordinarie", async () => {
    const w = await world();
    const cookie = await adminCookie();
    const ordinary = await switchOn(cookie, w.svets.id, { toWorkCenterId: w.kap.id, operationIds: [w.a10.id] });
    expect(ordinary.statusCode).toBe(409);
    expect(ordinary.json().problems[0].reason).toBe("Resurs 200 är redan alternativ på operationen — byt på artikelkortet");
    const alternative = await switchOn(cookie, w.kap.id, { toWorkCenterId: w.svets.id, operationIds: [w.a10.id] });
    expect(alternative.statusCode).toBe(409);
    expect(alternative.json().problems[0].reason).toBe("Resurs 100 är redan operationens ordinarie resurs — ta bort 200 ur alternativen på artikelkortet");
    // A skipped-only switch writes nothing and logs nothing.
    const none = await switchOn(cookie, w.kap.id, { toWorkCenterId: w.svets.id, operationIds: [w.a10.id], skipBlocked: true });
    expect(none.statusCode).toBe(200);
    expect(none.json()).toMatchObject({ switched: [], skipped: [{ operationId: w.a10.id }] });
    expect(await db.select().from(auditLog).where(eq(auditLog.action, "routing_switched"))).toHaveLength(0);
  });

  it("refuses the target as such: the same, inactive, the other kind, unknown", async () => {
    const w = await world();
    const cookie = await adminCookie();
    const body = (toWorkCenterId: string, operationIds = [w.a20.id]) => ({ toWorkCenterId, operationIds });
    const same = await switchOn(cookie, w.kap.id, body(w.kap.id));
    expect([same.statusCode, same.json().code, same.json().error]).toEqual([400, "work-center-switch-invalid", "Välj en annan resurs än 200"]);
    expect((await switchOn(cookie, w.kap.id, body(w.gammal.id))).json().error).toBe("Resurs 500 är inaktiv");
    expect((await switchOn(cookie, w.kap.id, body(w.lego.id))).statusCode).toBe(400);
    expect((await switchOn(cookie, w.lego.id, body(w.kap.id, [w.c10.id]))).statusCode).toBe(400);
    const unknown = "11111111-1111-4111-8111-111111111111";
    const toUnknown = await switchOn(cookie, w.kap.id, body(unknown));
    expect([toUnknown.statusCode, toUnknown.json().code]).toEqual([404, "work-center-not-found"]);
    expect((await switchOn(cookie, unknown, body(w.bock.id))).statusCode).toBe(404);
    // The body: at least one operation, no unknown keys.
    expect((await switchOn(cookie, w.kap.id, body(w.bock.id, []))).statusCode).toBe(400);
    expect((await switchOn(cookie, w.kap.id, { ...body(w.bock.id), extra: true })).statusCode).toBe(400);
    expect((await routing(w.a.id))[1]!.workCenterId).toBe(w.kap.id);
  });

  it("lets a lego operation's supplier follow the new legoresurs unless it was chosen for the operation; prices stay", async () => {
    const w = await world();
    const cookie = await adminCookie();
    const res = await switchOn(cookie, w.lego.id, { toWorkCenterId: w.lack.id, operationIds: [w.c10.id, w.c20.id] });
    expect(res.statusCode, res.body).toBe(200);
    const legoRows = async () =>
      (await db.select().from(routingOperations).where(eq(routingOperations.articleId, w.c.id)).orderBy(routingOperations.sequenceNo)).map((r) => [
        r.sequenceNo,
        r.workCenterId,
        r.subcontractSupplierId,
        r.setupPrice,
        r.transportPrice,
        r.unitPrice,
      ]);
    expect(await legoRows()).toEqual([
      // Zink AB was Förzinkning's own: it follows to Lackering's Färg AB.
      [10, w.lack.id, w.farg.id, "450.00", "200.00", "12.5000"],
      // Annan AB was chosen for the operation: it stays.
      [20, w.lack.id, w.annan.id, null, null, "3.0000"],
    ]);
    // A legoresurs without a supplier leaves every supplier as it was.
    expect((await switchOn(cookie, w.lack.id, { toWorkCenterId: w.blast.id, operationIds: [w.c10.id, w.c20.id] })).statusCode).toBe(200);
    expect(await legoRows()).toEqual([
      [10, w.blast.id, w.farg.id, "450.00", "200.00", "12.5000"],
      [20, w.blast.id, w.annan.id, null, null, "3.0000"],
    ]);
  });

  it("reads the target through its lock: a type change to lego in progress is waited for, then refused", async () => {
    const w = await world();
    const cookie = await adminCookie();
    let changed!: () => void;
    const inChange = new Promise<void>((resolve) => (changed = resolve));
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    // updateWorkCenter's own lock mode: the UPDATE holds Bock FOR NO KEY
    // UPDATE until it commits.
    const typeChange = db.transaction(async (tx) => {
      await tx.update(workCenters).set({ type: "subcontract" }).where(eq(workCenters.id, w.bock.id));
      changed();
      await held;
    });
    await inChange;
    const switching = switchOn(cookie, w.kap.id, { toWorkCenterId: w.bock.id, operationIds: [w.a20.id] });
    await waitForLockWaiter().finally(release);
    await typeChange;
    const res = await switching;
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(/^Resurs 400 är en legoresurs/);
    expect((await routing(w.a.id))[1]!.workCenterId).toBe(w.kap.id);
  });

  it("is the beredning's write: Artiklar or Tillverkning", async () => {
    const w = await world();
    const payload = { toWorkCenterId: w.bock.id, operationIds: [w.a20.id] };
    expect((await switchOn(await userCookie(["inkop"]), w.kap.id, payload)).statusCode).toBe(403);
    expect((await switchOn(await userCookie(["tillverkningsorder_las"]), w.kap.id, payload)).statusCode).toBe(403);
    expect((await switchOn(await userCookie(["artiklar"]), w.kap.id, payload)).statusCode).toBe(200);
    expect((await switchOn(await userCookie(["tillverkning"]), w.bock.id, { toWorkCenterId: w.kap.id, operationIds: [w.a20.id] })).statusCode).toBe(200);
  });
});

// "Byt också på öppna tillverkningsordrar" (the user 2026-12-09, "Ja tack.
// Det låter trevligt"): the switched operations' work still waiting on the
// resource on open TOs moves too, each TO operation through Ändra's own
// path — its refusals, its replanning and its Historik row.
describe("POST …/switch with includeOpenOrders", () => {
  async function createOrder(cookie: string, articleId: string) {
    const res = await app.inject({ method: "POST", url: "/api/v1/manufacturing-orders", headers: { cookie }, payload: { articleId, quantity: 5 } });
    expect(res.statusCode, res.body).toBe(201);
    return res.json() as { id: string; orderNumber: string };
  }
  type OrderOperation = { id: string; sequenceNo: number; workCenterId: string; workCenterCode: string; resourceLocked: boolean; resources: { code: string; rank: number }[] };
  async function orderOperations(cookie: string, orderId: string): Promise<OrderOperation[]> {
    const res = await app.inject({ url: `/api/v1/manufacturing-orders/${orderId}/operations`, headers: { cookie } });
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  }
  const listOf = async (cookie: string, workCenterId: string) =>
    (await app.inject({ url: `/api/v1/work-centers/${workCenterId}/routing-operations`, headers: { cookie } })).json() as {
      rows: { id: string; openOrderOperations: number }[];
    };

  it("counts the waiting TO operations in the list (Öppna TO) and moves them with the beredning", async () => {
    const w = await world();
    const cookie = await adminCookie();
    const first = await createOrder(cookie, w.a.id);
    const second = await createOrder(cookie, w.a.id);
    // A done operation and a cancelled order are not waiting.
    const secondOps = await orderOperations(cookie, second.id);
    await db.update(moOperations).set({ status: "done" }).where(eq(moOperations.id, secondOps.find((o) => o.sequenceNo === 20)!.id));
    const third = await createOrder(cookie, w.a.id);
    expect((await app.inject({ method: "POST", url: `/api/v1/manufacturing-orders/${third.id}/cancel`, headers: { cookie } })).statusCode).toBe(200);

    expect((await listOf(cookie, w.kap.id)).rows.find((r) => r.id === w.a20.id)!.openOrderOperations).toBe(1);

    const res = await switchOn(cookie, w.kap.id, { toWorkCenterId: w.bock.id, operationIds: [w.a20.id], includeOpenOrders: true });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().orders).toMatchObject({
      switched: [{ manufacturingOrderId: first.id, orderNumber: first.orderNumber, sequenceNo: 20, warnings: [] }],
      skipped: [],
    });
    expect((await orderOperations(cookie, first.id)).find((o) => o.sequenceNo === 20)!.workCenterId).toBe(w.bock.id);
    expect((await orderOperations(cookie, second.id)).find((o) => o.sequenceNo === 20)!.workCenterId).toBe(w.kap.id);
    expect((await listOf(cookie, w.bock.id)).rows.find((r) => r.id === w.a20.id)!.openOrderOperations).toBe(1);

    // The TO's Historik has the TO card's own row for the change.
    const [changed] = await db.select().from(auditLog).where(and(eq(auditLog.entityId, first.orderNumber), eq(auditLog.action, "operation_changed")));
    expect(changed!.detail).toMatchObject({ sequenceNo: 20, workCenterCode: "400" });
  });

  it("lets the new resource take the old one's place among the TO operation's alternatives", async () => {
    const w = await world();
    const cookie = await adminCookie();
    const order = await createOrder(cookie, w.a.id);
    const before = (await orderOperations(cookie, order.id)).find((o) => o.sequenceNo === 10)!;
    expect(before.resources.map((r) => [r.code, r.rank])).toEqual([["100", 0], ["200", 1], ["300", 2]]);

    // Svets is A op 10's ordinarie: Bock takes its place in the beredning
    // and on the TO, where Kap and Laser stay as alternatives.
    const res = await switchOn(cookie, w.svets.id, { toWorkCenterId: w.bock.id, operationIds: [w.a10.id], includeOpenOrders: true });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().orders.switched).toHaveLength(1);
    const after = (await orderOperations(cookie, order.id)).find((o) => o.sequenceNo === 10)!;
    expect(after.workCenterId).toBe(w.bock.id);
    expect(after.resources.map((r) => [r.code, r.rank])).toEqual([["400", 0], ["200", 1], ["300", 2]]);
    expect(after.resourceLocked).toBe(false);

    // A TO operation switched to an alternative (Kap) moves when Kap does:
    // Laser is already one of its resources, so it goes there.
    const switchToKap = await app.inject({
      method: "PATCH",
      url: `/api/v1/manufacturing-orders/${order.id}/operations/${after.id}`,
      headers: { cookie },
      payload: { workCenterId: w.kap.id },
    });
    expect(switchToKap.statusCode, switchToKap.body).toBe(200);
    const toLaser = await switchOn(cookie, w.kap.id, { toWorkCenterId: w.laser.id, operationIds: [w.a10.id, w.a20.id], includeOpenOrders: true, skipBlocked: true });
    expect(toLaser.statusCode, toLaser.body).toBe(200);
    // In the beredning Laser is already alternativ 2 on A op 10, so only op 20
    // moved there — and only op 20's TO operation follows.
    expect(toLaser.json().skipped.map((p: { operationId: string }) => p.operationId)).toEqual([w.a10.id]);
    expect(toLaser.json().orders.switched.map((o: { sequenceNo: number }) => o.sequenceNo)).toEqual([20]);
    expect((await orderOperations(cookie, order.id)).find((o) => o.sequenceNo === 10)!.workCenterId).toBe(w.kap.id);
  });

  it("reports a TO operation the TO card would refuse and switches the rest", async () => {
    const w = await world();
    const cookie = await adminCookie();
    const stamped = await createOrder(cookie, w.a.id);
    const free = await createOrder(cookie, w.a.id);
    const stampedOp = (await orderOperations(cookie, stamped.id)).find((o) => o.sequenceNo === 20)!;
    const [employee] = await db.insert(employees).values({ employeeNumber: `E-${crypto.randomUUID().slice(0, 6)}`, name: "Stina" }).returning();
    await db.insert(stampSessions).values({ employeeId: employee!.id, moOperationId: stampedOp.id, workCenterId: w.kap.id });

    const res = await switchOn(cookie, w.kap.id, { toWorkCenterId: w.bock.id, operationIds: [w.a20.id], includeOpenOrders: true });
    expect(res.statusCode, res.body).toBe(200);
    const orders = res.json().orders;
    expect(orders.switched.map((o: { orderNumber: string }) => o.orderNumber)).toEqual([free.orderNumber]);
    expect(orders.skipped).toMatchObject([{ manufacturingOrderId: stamped.id, orderNumber: stamped.orderNumber, sequenceNo: 20, code: "mo-operation-stamped" }]);
    // The beredning moved all the same.
    expect((await routing(w.a.id))[1]!.workCenterId).toBe(w.bock.id);
    expect((await orderOperations(cookie, stamped.id)).find((o) => o.sequenceNo === 20)!.workCenterId).toBe(w.kap.id);
  });

  it("leaves the TOs alone unless asked, and asks Tillverkning to be asked", async () => {
    const w = await world();
    const admin = await adminCookie();
    const order = await createOrder(admin, w.a.id);
    const plain = await switchOn(admin, w.kap.id, { toWorkCenterId: w.bock.id, operationIds: [w.a20.id] });
    expect(plain.statusCode).toBe(200);
    expect(plain.json().orders).toBeNull();
    expect((await orderOperations(admin, order.id)).find((o) => o.sequenceNo === 20)!.workCenterId).toBe(w.kap.id);

    // Artiklar may change the beredning but not the TOs: refused before
    // anything moves.
    const articles = await userCookie(["artiklar"]);
    const refused = await switchOn(articles, w.bock.id, { toWorkCenterId: w.kap.id, operationIds: [w.a20.id], includeOpenOrders: true });
    expect([refused.statusCode, refused.json().code]).toEqual([403, "work-center-switch-orders-forbidden"]);
    expect((await routing(w.a.id))[1]!.workCenterId).toBe(w.bock.id);
  });
});
