import { createArticleSchema, createWorkCenterSchema } from "@navet/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { RouteOptions } from "fastify";
import { sql } from "drizzle-orm";
import { db, permissionGroups, users } from "@navet/db";
import { buildApp } from "../src/app.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";
import { createManufacturingRepository } from "../src/modules/manufacturing/repository/manufacturing.repository.js";
import { createManufacturingService } from "../src/modules/manufacturing/service/manufacturing.service.js";
import { createTimeReportRepository } from "../src/modules/timereport/repository/timereport.repository.js";
import { createTimeReportService } from "../src/modules/timereport/service/timereport.service.js";
import { testArticleService, testDocumentPdfService } from "./helpers/services.js";
import { makeVariantService } from "./helpers/configurator.js";
import { multipartFile } from "./helpers/banking.js";
import { parsed } from "./helpers/parsed.js";
import { unwiredSalesOrderLinks } from "./helpers/unwired";

// Endast läsning: a read-only account (users.read_only) may open everything
// its permission group gives but change nothing. requireAuth (and the
// configurator scope's requireAuthOrClient) refuse every non-GET request from
// it with 403 read-only-account, except the routes marked readOnlySafe —
// POSTs that only compute and answer, and the account's own personal
// settings. Everything goes through the real app.

const authService = createAuthService(createAuthRepository(db), "unused", createAuditRepository(db));
const mfgService = createManufacturingService(createManufacturingRepository(db), testDocumentPdfService, testArticleService, unwiredSalesOrderLinks);
const timeReportService = createTimeReportService(
  createTimeReportRepository(db),
  mfgService,
  { isDateLocked: async () => false },
  { log: async () => {} }
);
const configurator = makeVariantService();

const TRUNCATE = sql`TRUNCATE configurator_variants, configurator_rules, configurator_values, configurator_groups, configurator_templates,
  cost_calculations, article_files, mo_reports, mo_report_materials, attendance_sessions, stamp_sessions, time_reports, employees,
  mo_material_consumptions, mo_operations, manufacturing_orders, routing_operations, work_centers, production_groups,
  bom_components, stock_transactions, sales_order_rows, sales_orders, customers, articles, audit_log, user_settings, users CASCADE`;
// Only this file's groups — the seeded ALLA/VERKSTAD belong to other files.
const DELETE_GROUPS = sql`DELETE FROM permission_groups WHERE code LIKE 'LAS%'`;

// The tables any of the requests below could write to. A read-only request
// must leave every count as it was.
const WATCHED = [
  "articles",
  "article_files",
  "cost_calculations",
  "configurator_variants",
  "manufacturing_orders",
  "mo_operations",
  "mo_operation_resources",
  "routing_operation_alternatives",
  "stamp_sessions",
  "attendance_sessions",
  "time_reports",
  "sales_orders",
  "sales_order_rows",
  "stock_transactions",
  "user_settings",
  "audit_log",
] as const;

async function counts(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const table of WATCHED) {
    const [row] = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM ${sql.identifier(table)}`);
    out[table] = row!.n;
  }
  return out;
}

// Every menu: what the demo account gets.
const ALL_MENUS = ["artiklar", "inkop", "forsaljning", "tillverkning", "lager", "personal", "ekonomi", "rapporter"];
const PASSWORD = "correcthorsebattery";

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

async function adminSession() {
  const email = `admin-${crypto.randomUUID()}@example.com`;
  const admin = await authService.createUser({ email, password: PASSWORD, name: "Admin", role: "admin" });
  return { admin, cookie: await login(email) };
}

// The read-only account is created through the real admin route, as System →
// Användare does it.
async function readOnlySession(adminCookie: string) {
  const [group] = await db
    .insert(permissionGroups)
    .values({ code: `LAS${crypto.randomUUID().slice(0, 6)}`, name: "Demo", permissions: ALL_MENUS })
    .returning();
  const email = `demo-${crypto.randomUUID()}@example.com`;
  const res = await app.inject({
    method: "POST",
    url: "/api/v1/auth/users",
    headers: { cookie: adminCookie },
    payload: { email, password: PASSWORD, name: "Demo", role: "user", permissionGroupId: group!.id, readOnly: true },
  });
  expect(res.statusCode).toBe(201);
  expect(res.json().readOnly).toBe(true);
  return { user: res.json() as { id: string }, cookie: await login(email) };
}

// A released TO with one operation, an employee to stamp with, a variants
// template with one choice and a purchased part.
async function fixtures(adminId: string) {
  const product = await testArticleService.createArticle(parsed(createArticleSchema, {
    articleNumber: `P-${crypto.randomUUID().slice(0, 8)}`,
    name: "Diskbänk",
    type: "manufactured",
    active: true,
  }));
  const part = await testArticleService.createArticle({
    articleNumber: `K-${crypto.randomUUID().slice(0, 8)}`,
    name: "Skruv",
    type: "purchased",
    unit: "st",
    active: true,
  } as never);
  const workCenter = await mfgService.createWorkCenter(parsed(createWorkCenterSchema, { code: "100", name: "Svets", active: true }));
  const routing = await mfgService.createRoutingOperation(product.id, { sequenceNo: 10, workCenterId: workCenter.id, setupTime: 10, runTimePerUnit: 2 });
  const order = await mfgService.createManufacturingOrder({ articleId: product.id, quantity: 5 }, adminId);
  const [operation] = await mfgService.listOperations(order.id);
  const employee = await timeReportService.createEmployee({ employeeNumber: "107", name: "Urban", active: true });

  const template = await testArticleService.createArticle(parsed(createArticleSchema, {
    articleNumber: `T-${crypto.randomUUID().slice(0, 8)}`,
    name: "Papperskorg",
    type: "manufactured",
    active: true,
  }));
  await configurator.createTemplate(template.id, { mode: "variants" });
  const lock = await configurator.createGroup(template.id, { code: "LOCK", name: "Lås", kind: "choice", required: true });
  await configurator.createValue(template.id, lock.id, { code: "A", name: "Lås A", priceAdd: 0, active: true });

  return { product, part, order, operation: operation!, employee, template, routing };
}

describe("Endast läsning — the session", () => {
  it("carries readOnly on /auth/me and in the user list", async () => {
    const { cookie: adminCookie } = await adminSession();
    const { user, cookie } = await readOnlySession(adminCookie);

    const me = await app.inject({ method: "GET", url: "/api/v1/auth/me", headers: { cookie } });
    expect(me.json()).toMatchObject({ id: user.id, readOnly: true });
    const adminMe = await app.inject({ method: "GET", url: "/api/v1/auth/me", headers: { cookie: adminCookie } });
    expect(adminMe.json().readOnly).toBe(false);

    const list = await app.inject({ method: "GET", url: "/api/v1/auth/users", headers: { cookie: adminCookie } });
    expect(list.json().find((u: { id: string }) => u.id === user.id).readOnly).toBe(true);
  });
});

describe("Endast läsning — writes are refused", () => {
  it("refuses representative writes across modules with 403 read-only-account and writes nothing", async () => {
    const { admin, cookie: adminCookie } = await adminSession();
    const { user, cookie } = await readOnlySession(adminCookie);
    const f = await fixtures(admin.id);
    const before = await counts();

    const attempts = [
      // Artiklar: Ny artikel
      { method: "POST", url: "/api/v1/articles", payload: { name: "Ny", type: "purchased" } },
      { method: "PATCH", url: `/api/v1/articles/${f.product.id}`, payload: { name: "Ändrad" } },
      // Försäljning: Ny kundorder (the configurator scope, requireAuthOrClient)
      { method: "POST", url: "/api/v1/quotes", payload: { customerId: crypto.randomUUID(), rows: [] } },
      // Alternativa resurser: the beredning's set and Byt till / Vald för hand
      { method: "PATCH", url: `/api/v1/articles/${f.product.id}/routing/${f.routing.id}`, payload: { alternatives: [] } },
      { method: "PATCH", url: `/api/v1/manufacturing-orders/${f.order.id}/operations/${f.operation.id}`, payload: { resourceLocked: true } },
      // Tillverkning: stämpla in i terminalen
      { method: "POST", url: "/api/v1/stamp-sessions", payload: { employeeId: f.employee.id, moOperationId: f.operation.id } },
      { method: "POST", url: "/api/v1/attendance-sessions", payload: { employeeId: f.employee.id } },
      // Lager
      { method: "POST", url: "/api/v1/stock/transactions", payload: { articleId: f.part.id, quantityDelta: 5 } },
      // DELETE, even of something that does not exist
      { method: "DELETE", url: `/api/v1/time-reports/${crypto.randomUUID()}` },
      // Own account: the password (personal settings are the exception, below)
      { method: "PATCH", url: `/api/v1/auth/users/${user.id}`, payload: { password: "ett-nytt-losenord" } },
      // Konfigurera på orderraden creates a variant article
      { method: "POST", url: `/api/v1/configurator/${f.template.id}/variant`, payload: { selection: { LOCK: "A" } } },
      // Saving a calculation
      { method: "POST", url: `/api/v1/articles/${f.product.id}/cost-calculations/pre-calculate`, payload: { quantity: 1, save: true } },
      // … also a saved Pröva påslag, and a body that does not parse (a cost
      // markup tried) counts as a write: fail closed (#16)
      {
        method: "POST",
        url: `/api/v1/articles/${f.product.id}/cost-calculations/pre-calculate`,
        payload: { quantity: 1, save: true, markups: { generalMarkupPercent: 35 } },
      },
      { method: "POST", url: `/api/v1/articles/${f.product.id}/cost-calculations/pre-calculate`, payload: { quantity: 1, markups: { moPercent: 10 } } },
      // Varugruppens påslag
      { method: "PATCH", url: `/api/v1/article-groups/${crypto.randomUUID()}`, payload: { code: "3", name: "Diskbänkar", generalMarkupPercent: 40 } },
      { method: "POST", url: `/api/v1/manufacturing-orders/${f.order.id}/cost-calculations/post-calculate`, payload: { save: true } },
      // Förkalkylera flera (#27): the save writes calculations (and prices)
      {
        method: "POST",
        url: "/api/v1/costing/pre-calculations/batch/save",
        payload: { items: [{ articleId: f.product.id, quantity: 1 }], setStandardCost: true, setSalesPrice: true },
      },
      // Efterkalkylera flera (#34): the save writes efterkalkyler
      { method: "POST", url: "/api/v1/costing/post-calculations/batch/save", payload: { manufacturingOrderIds: [f.order.id] } },
      // Reservationen after the delivery-time check
      { method: "POST", url: "/api/v1/delivery-time-check/apply", payload: { salesOrderId: crypto.randomUUID(), deliveryDate: "2030-01-01" } },
    ] as const;

    for (const attempt of attempts) {
      const res = await app.inject({ ...attempt, headers: { cookie } });
      expect([`${attempt.method} ${attempt.url}`, res.statusCode, res.json().code]).toEqual([
        `${attempt.method} ${attempt.url}`,
        403,
        "read-only-account",
      ]);
      expect(res.json().error).toBe("Kontot kan bara läsa — ändringar är avstängda.");
    }

    // Filuppladdning (multipart)
    const upload = await app.inject({
      method: "POST",
      url: `/api/v1/articles/${f.product.id}/files`,
      headers: { cookie, ...multipartFile("ritning.pdf", "%PDF-1.4\n%%EOF\n").headers },
      payload: multipartFile("ritning.pdf", "%PDF-1.4\n%%EOF\n").payload,
    });
    expect([upload.statusCode, upload.json().code]).toEqual([403, "read-only-account"]);

    expect(await counts()).toEqual(before);
  });

  it("is the flag, not the group: the same user may write once Endast läsning is cleared", async () => {
    const { cookie: adminCookie } = await adminSession();
    const { user, cookie } = await readOnlySession(adminCookie);
    const article = { name: "Ny", type: "purchased" };

    const refused = await app.inject({ method: "POST", url: "/api/v1/articles", headers: { cookie }, payload: article });
    expect(refused.statusCode).toBe(403);

    const cleared = await app.inject({
      method: "PATCH",
      url: `/api/v1/auth/users/${user.id}`,
      headers: { cookie: adminCookie },
      payload: { readOnly: false },
    });
    expect([cleared.statusCode, cleared.json().readOnly]).toEqual([200, false]);

    // The same session — verifyToken reads the account on every request.
    const allowed = await app.inject({ method: "POST", url: "/api/v1/articles", headers: { cookie }, payload: article });
    expect(allowed.statusCode).toBe(201);
  });
});

describe("Endast läsning — reads and side-effect-free POSTs work", () => {
  it("opens the registers and cards", async () => {
    const { admin, cookie: adminCookie } = await adminSession();
    const { cookie } = await readOnlySession(adminCookie);
    const f = await fixtures(admin.id);

    for (const url of [
      "/api/v1/articles",
      `/api/v1/articles/${f.product.id}`,
      "/api/v1/manufacturing-orders",
      `/api/v1/manufacturing-orders/${f.order.id}/operations`,
      "/api/v1/sales-orders",
      "/api/v1/purchase-orders",
      "/api/v1/stock/balances",
      "/api/v1/me/settings",
    ]) {
      const res = await app.inject({ method: "GET", url, headers: { cookie } });
      expect([url, res.statusCode]).toEqual([url, 200]);
    }
  });

  it("runs every allowlisted POST and writes nothing", async () => {
    const { admin, cookie: adminCookie } = await adminSession();
    const { cookie } = await readOnlySession(adminCookie);
    const f = await fixtures(admin.id);
    // An order for the markups preview (#16 etapp 3).
    const customer = await app.inject({ method: "POST", url: "/api/v1/customers", headers: { cookie: adminCookie }, payload: { name: "Kund AB" } });
    const quote = await app.inject({
      method: "POST",
      url: "/api/v1/quotes",
      headers: { cookie: adminCookie },
      payload: { customerId: customer.json().id, rows: [{ articleId: f.part.id, quantity: 1, unitPrice: 10 }] },
    });
    expect(quote.statusCode).toBe(201);
    const before = await counts();

    const calls = [
      { url: "/api/v1/delivery-time-check", payload: { rows: [{ articleId: f.part.id, quantity: 2 }] } },
      { url: `/api/v1/articles/${f.product.id}/cost-calculations/pre-calculate`, payload: { quantity: 1 } },
      { url: `/api/v1/articles/${f.product.id}/cost-calculations/pre-calculate`, payload: { quantity: 1, save: false } },
      // Pröva påslag (#16) is still a preview.
      {
        url: `/api/v1/articles/${f.product.id}/cost-calculations/pre-calculate`,
        payload: { quantity: 1, markups: { generalMarkupPercent: 35, materialMarkupPercent: 0 } },
      },
      // Förkalkylera flera (#27): the preview over a selection is a preview.
      { url: "/api/v1/costing/pre-calculations/batch", payload: { selection: { activeOnly: true }, fallbackQuantity: 1 } },
      { url: "/api/v1/costing/pre-calculations/batch", payload: { selection: { copied: true }, fallbackQuantity: 2, multiLevel: true } },
      { url: "/api/v1/costing/pre-calculations/batch/selection", payload: { selection: { activeOnly: true } } },
      // Efterkalkylera flera (#34): the preview and Visa urval write nothing.
      { url: "/api/v1/costing/post-calculations/batch", payload: { selection: { statuses: ["planned", "released", "in_progress", "done"] } } },
      { url: "/api/v1/costing/post-calculations/batch/selection", payload: { selection: { statuses: ["planned", "released", "in_progress", "done"] } } },
      { url: `/api/v1/manufacturing-orders/${f.order.id}/cost-calculations/post-calculate`, payload: undefined },
      { url: `/api/v1/manufacturing-orders/${f.order.id}/cost-calculations/post-calculate`, payload: { save: false } },
      { url: `/api/v1/articles/${f.template.id}/configurator/variants/preview`, payload: { sets: { LOCK: ["A"] }, calcQuantity: 1 } },
      { url: `/api/v1/configurator/${f.template.id}/evaluate`, payload: { selection: { LOCK: "A" } } },
      { url: `/api/v1/configurator/${f.template.id}/derive`, payload: { selection: { LOCK: "A" } } },
      // Påslag på offert och order (#16 etapp 3): what new markups would reprice.
      { url: `/api/v1/sales-orders/${quote.json().order.id}/markups/preview`, payload: { generalMarkupPercent: 30 } },
    ];
    for (const call of calls) {
      const res = await app.inject({ method: "POST", url: call.url, headers: { cookie }, payload: call.payload });
      expect([call.url, res.statusCode]).toEqual([call.url, 200]);
    }

    expect(await counts()).toEqual(before);
  });

  // The deliberate exception: the account's own preferences (favoriter,
  // tema, rader per sida) are not business data.
  it("stores its own personal settings and nothing else", async () => {
    const { cookie: adminCookie } = await adminSession();
    const { cookie } = await readOnlySession(adminCookie);
    const before = await counts();

    const res = await app.inject({
      method: "PATCH",
      url: "/api/v1/me/settings",
      headers: { cookie },
      payload: { listPageSize: 25, favorites: [{ href: "/forsaljning/ordrar", title: "Kundorder" }], overviewCards: ["stock"] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ listPageSize: 25, favorites: [{ href: "/forsaljning/ordrar", title: "Kundorder" }] });
    expect((await app.inject({ method: "GET", url: "/api/v1/me/settings", headers: { cookie } })).json().favorites).toHaveLength(1);
    expect((await app.inject({ method: "GET", url: "/api/v1/me/settings", headers: { cookie } })).json().overviewCards).toEqual(["stock"]);

    expect(await counts()).toEqual({ ...before, user_settings: before.user_settings! + 3 });
  });

  it("can always log out", async () => {
    const { cookie: adminCookie } = await adminSession();
    const { cookie } = await readOnlySession(adminCookie);
    const res = await app.inject({ method: "POST", url: "/api/v1/auth/logout", headers: { cookie } });
    expect(res.statusCode).toBe(204);
    expect(res.cookies.find((c) => c.name === "session")?.value).toBe("");
  });
});

describe("Endast läsning — never an administrator", () => {
  it("refuses read-only together with role admin, on create and on either side of an edit", async () => {
    const { cookie: adminCookie } = await adminSession();
    const create = await app.inject({
      method: "POST",
      url: "/api/v1/auth/users",
      headers: { cookie: adminCookie },
      payload: { email: "ro-admin@example.com", password: PASSWORD, name: "X", role: "admin", readOnly: true },
    });
    expect([create.statusCode, create.json().code]).toEqual([400, "read-only-admin"]);

    const { user } = await readOnlySession(adminCookie);
    const promote = await app.inject({
      method: "PATCH",
      url: `/api/v1/auth/users/${user.id}`,
      headers: { cookie: adminCookie },
      payload: { role: "admin" },
    });
    expect([promote.statusCode, promote.json().code]).toEqual([400, "read-only-admin"]);

    const second = await authService.createUser({ email: "admin2@example.com", password: PASSWORD, name: "A2", role: "admin" });
    const restrict = await app.inject({
      method: "PATCH",
      url: `/api/v1/auth/users/${second.id}`,
      headers: { cookie: adminCookie },
      payload: { readOnly: true },
    });
    expect([restrict.statusCode, restrict.json().code]).toEqual([400, "read-only-admin"]);

    // Both at once is fine when it ends as a non-admin.
    const demote = await app.inject({
      method: "PATCH",
      url: `/api/v1/auth/users/${second.id}`,
      headers: { cookie: adminCookie },
      payload: { role: "user", readOnly: true },
    });
    expect([demote.statusCode, demote.json().readOnly, demote.json().role]).toEqual([200, true, "user"]);
  });

  it("has the database refuse it too (migration 0128's CHECK)", async () => {
    await expect(
      db.insert(users).values({ email: "x@example.com", passwordHash: "x", name: "X", role: "admin", readOnly: true })
    ).rejects.toThrow();
  });
});

describe("Endast läsning — the allowlist", () => {
  // Pinned so a new readOnlySafe route is a reviewed decision: each must only
  // compute and answer, PATCH /me/settings excepted (see docs/manual/system.md,
  // Endast läsning).
  it("is exactly these routes", async () => {
    const routes: RouteOptions[] = [];
    const inventory = buildApp();
    inventory.addHook("onRoute", (route) => {
      routes.push(route);
    });
    await inventory.ready();
    await inventory.close();
    const marked = routes
      .filter((r) => (r.config as { readOnlySafe?: unknown } | undefined)?.readOnlySafe !== undefined)
      .map((r) => `${r.method} ${r.url}`)
      .sort();
    expect(marked).toEqual(
      [
        "POST /api/v1/delivery-time-check",
        "POST /api/v1/articles/:id/cost-calculations/pre-calculate",
        "POST /api/v1/manufacturing-orders/:id/cost-calculations/post-calculate",
        "POST /api/v1/articles/:id/configurator/variants/preview",
        "POST /api/v1/configurator/:articleId/derive",
        "POST /api/v1/configurator/:articleId/evaluate",
        "POST /api/v1/themes/validate",
        // Utjämning: the week schedule form's förhandsvisning.
        "POST /api/v1/week-schedules/preview",
        // Tillägg: the manifest preview (admin only) and the context token a
        // plugin page or tab is opened with — computed and signed, nothing written.
        "POST /api/v1/plugins/preview",
        "POST /api/v1/plugins/:id/context",
        // Etiketter (#4): a PDF of article / lagerplats labels — POST only
        // for the id list, nothing is written.
        "POST /api/v1/articles/labels",
        "POST /api/v1/stock/locations/labels",
        // … and batch- and serienummeretiketter (#8 etapp 2 steg 5).
        "POST /api/v1/stock/batches/labels",
        // … and inleveransetiketter and pallkort INLEVERANS — POST for the
        // receipt ids (a serial receive call is one id per styck).
        "POST /api/v1/purchase-orders/:id/receipts/labels",
        "POST /api/v1/purchase-orders/:id/receipts/pallet-card",
        // Byt leverantör på inköpsordern: the preview — the change is its
        // own route and is refused.
        "POST /api/v1/purchase-orders/:id/change-supplier/preview",
        // Byt kund på offert/kundorder: the preview — the change is its own
        // route and is refused.
        "POST /api/v1/sales-orders/:id/change-customer/preview",
        // Påslag på offert och order (#16 etapp 3): the header's repricing
        // preview — the save is the header PATCH.
        "POST /api/v1/sales-orders/:id/markups/preview",
        // Förkalkylera flera (#27): the preview runs the card's preCalculate
        // without save over the selection — computed and answered, nothing
        // written; the save is its own route and is refused. costing.md.
        "POST /api/v1/costing/pre-calculations/batch",
        // Visa urval: the same selection listed, nothing calculated.
        "POST /api/v1/costing/pre-calculations/batch/selection",
        // Efterkalkylera flera (#34): the TO card's efterkalkyl without save
        // over a selection of orders, and the selection listed. The save is
        // its own route and is refused.
        "POST /api/v1/costing/post-calculations/batch",
        "POST /api/v1/costing/post-calculations/batch/selection",
        // The one route that writes: the account's own preferences.
        "PATCH /api/v1/me/settings",
        // Kopierat (#28): the three writes to the user's own working list of
        // articles. They DO write — a deliberate exception like /me/settings:
        // the list is personal (user_copied_articles, cascades with the
        // user), never business data, and a read-only account that cannot
        // keep a working list cannot use Förkalkylera flera or the register's
        // Kopierat filter. article.md, copied-articles.route.test.ts.
        "POST /api/v1/articles/copied",
        "POST /api/v1/articles/copied/remove",
        "DELETE /api/v1/articles/copied",
        // Mina inställningar: Byt lösenord writes the account's own password
        // (users' choice 2026-11-13 — the account's own credential, like
        // /me/settings), and the send dialogs' text is only filled in.
        "POST /api/v1/me/password",
        "POST /api/v1/me/mail-text",
        // Arbetsytan sparas (förslag 6): the account's own open tabs, saved as
        // it works — like /me/settings, never business data.
        "PUT /api/v1/me/open-tabs",
        // Meddelanden: the account's own communication with other users —
        // they DO write (conversations, messages, the participant's own
        // read/archive marks), never business data (users' choice
        // 2026-11-18, messages.md). The terminal's OK, läst
        // (POST /messages/employees/:employeeId/read) is NOT here: like
        // stamping it is refused. messages.route.test.ts.
        "POST /api/v1/conversations",
        "POST /api/v1/conversations/:id/messages",
        "POST /api/v1/conversations/:id/read",
        "POST /api/v1/conversations/:id/archive",
        "POST /api/v1/conversations/:id/unarchive",
        "POST /api/v1/conversations/:id/remove-from-board",
        // Etapp 2 (0232): the same reasoning — who takes part in the
        // account's own conversations and its own messages. The employee's
        // reply from the terminal is NOT here. messages-participants.route.test.ts.
        "POST /api/v1/conversations/:id/participants",
        "DELETE /api/v1/conversations/:id/participants/:participantId",
        "POST /api/v1/conversations/:id/leave",
        "DELETE /api/v1/conversations/:id/messages/:messageId",
        // Terminalkod: the code after the anställningsnummer. Like a login
        // (which a read-only account also makes) it changes no business
        // data — only the counter of wrong attempts — and without it a
        // read-only account at the terminal could not read what it reads
        // with the setting off. Välj en kod (POST …/terminal-pin) is NOT
        // here. terminal-pin.route.test.ts.
        "POST /api/v1/employees/:id/terminal-pin/verify",
      ].sort()
    );
  });
});
