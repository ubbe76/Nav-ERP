import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, like, sql } from "drizzle-orm";
import { articleSuppliers, db, purchaseOrders, suppliers, systemSettings } from "@navet/db";
import { buildApp } from "../src/app.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";
import { stockholmToday } from "../src/modules/system/service/delivery-days.js";
import {
  createClaudeInterpreter,
  OC_WIRE_JSON_SCHEMA,
  parseOrderConfirmationAnswer,
} from "../src/modules/purchase/service/invoice-scan/claude-interpreter.js";
import type { CompanyIdentity, SupplierIdentity } from "../src/modules/purchase/service/invoice-scan/rules-interpreter.js";
import { interpretOrderConfirmationAi } from "../src/modules/purchase/service/order-confirmation/ai.js";
import { FAKE_BUYER, FAKE_SUPPLIER, jpegImage } from "./helpers/invoice-pdf.js";
import { createFakeInvoiceInterpreter, InvoiceInterpreterError, sampleAiOrderConfirmationFields } from "./helpers/fake-invoice-interpreter.js";

// Ordererkännanden, step 3 — the AI: the Claude request for an order
// confirmation (shape, refusal, cut-off), the local checks on the answer,
// and through the real app Tolka med AI, the row matching against the order,
// läge Av, the AI error as text and automatic AI after an upload. Never a
// network call (the fake interpreter, a fake fetch). All data made up.

const TODAY = stockholmToday();
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const sure = <T>(value: T) => ({ value, confidence: "high" as const });
const none = { value: null, confidence: "low" as const };

describe("the Claude request for an order confirmation", () => {
  const context = { companyName: FAKE_BUYER.name, companyOrgNumber: FAKE_BUYER.orgNumber, today: TODAY };
  const file = { contentType: "application/pdf" as const, data: Buffer.from("%PDF-1.7 test") };
  const text = (value: string, confidence = "high") => ({ value, confidence });
  const wire = () => ({
    supplier: Object.fromEntries(
      ["name", "orgNumber", "vatNumber", "bankgiro", "plusgiro", "iban", "bic", "address", "postalCode", "city", "country"].map((k) => [k, text("", "missing")])
    ),
    purchaseOrderReference: text("IO-1005"),
    supplierOrderNumber: text("SO-77812"),
    confirmationDate: text(TODAY),
    deliveryDate: text(addDays(TODAY, 10)),
    rows: [{ description: "Plåt", supplierArticleNumber: "PL-200", ourArticleNumber: "", quantity: 10, unitPrice: 250, deliveryDate: "", confidence: "high" }],
  });
  const message = (body: string, stop_reason: string) => ({
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content: stop_reason === "refusal" ? [] : [{ type: "text", text: body }],
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 10 },
  });
  function fakeFetch(body: unknown) {
    const requests: { headers: Headers; body: Record<string, unknown> }[] = [];
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ headers: new Headers(init?.headers), body: JSON.parse(String(init?.body ?? "{}")) });
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json", "request-id": "req_test" } });
    }) as typeof fetch;
    return { fetchImpl, requests };
  }

  it("sends the file with the order confirmation's format, medium effort and the refusal fallback", async () => {
    const { fetchImpl, requests } = fakeFetch(message(JSON.stringify(wire()), "end_turn"));
    const answer = await createClaudeInterpreter({ apiKey: "sk-test", model: "claude-opus-5-5" }, { fetch: fetchImpl }).interpretOrderConfirmation(file, context);
    expect(answer.truncated).toBe(false);
    expect(answer.fields).toMatchObject({ supplierOrderNumber: { value: "SO-77812" }, rows: [{ supplierArticleNumber: "PL-200", ourArticleNumber: null, deliveryDate: null }] });
    const [req] = requests;
    expect(req!.headers.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
    expect(req!.body).toMatchObject({ model: "claude-opus-5-5", fallbacks: "default", output_config: { effort: "medium", format: { type: "json_schema", schema: OC_WIRE_JSON_SCHEMA } } });
    expect(String(req!.body.system)).toContain("order confirmation");
    const content = (req!.body.messages as { content: { type: string }[] }[])[0]!.content;
    expect(content.map((b) => b.type)).toEqual(["document", "text"]);
  });

  it("reports a refusal and keeps the head of a cut-off answer", async () => {
    const refused = fakeFetch(message("", "refusal"));
    await expect(
      createClaudeInterpreter({ apiKey: "sk-test", model: "claude-opus-5-5" }, { fetch: refused.fetchImpl }).interpretOrderConfirmation(file, context)
    ).rejects.toMatchObject({ kind: "refusal" });
    const full = JSON.stringify(wire());
    const cut = fakeFetch(message(full.slice(0, full.indexOf('"rows"') + 12), "max_tokens"));
    const answer = await createClaudeInterpreter({ apiKey: "sk-test", model: "claude-opus-5-5" }, { fetch: cut.fetchImpl }).interpretOrderConfirmation(file, context);
    expect(answer).toMatchObject({ truncated: true, fields: { rows: [], supplierOrderNumber: { value: "SO-77812" } } });
  });

  it("has no nullable values and rows last", () => {
    expect(JSON.stringify(OC_WIRE_JSON_SCHEMA)).not.toContain('"null"');
    expect(Object.keys(OC_WIRE_JSON_SCHEMA.properties).at(-1)).toBe("rows");
    expect(parseOrderConfirmationAnswer("not json")).toBeNull();
  });
});

describe("interpretOrderConfirmationAi (the local checks)", () => {
  const company: CompanyIdentity = {
    name: FAKE_BUYER.name,
    orgNumber: FAKE_BUYER.orgNumber,
    vatNumber: FAKE_BUYER.vatNumber,
    bankgiro: FAKE_BUYER.bankgiro,
    plusgiro: null,
    iban: null,
    postalCode: FAKE_BUYER.postalCode,
  };
  const supplier = { id: "00000000-0000-4000-8000-000000000001", name: FAKE_SUPPLIER.name, orgNumber: FAKE_SUPPLIER.orgNumber, vatNumber: null, bankgiro: null, plusgiro: null, iban: null, currency: "SEK", country: "SE" } as SupplierIdentity;

  it("matches the supplier, keeps our number out of the supplier's field and checks the dates", () => {
    const result = interpretOrderConfirmationAi({
      fields: sampleAiOrderConfirmationFields({
        purchaseOrderReference: sure("IO-1005"),
        supplierOrderNumber: sure("IO-1005"),
        confirmationDate: sure("2026-02-30"),
        deliveryDate: sure(addDays(TODAY, 900)),
        rows: [{ description: "Plåt", supplierArticleNumber: null, ourArticleNumber: "BLT-10", quantity: 4, unitPrice: 12, deliveryDate: "snart", confidence: "high" }],
      }),
      company,
      suppliers: [supplier],
      today: TODAY,
      lines: [],
    });
    expect(result.supplier).toMatchObject({ matchedSupplierId: supplier.id, matchedBy: "org_number" });
    expect(result.supplierOrderNumber.value).toBeNull();
    expect(result.confirmationDate.value).toBeNull();
    expect(result.checks).toContain("Datumet 2026-02-30 är inget giltigt datum — fyll i det för hand");
    expect(result.deliveryDate).toMatchObject({ value: addDays(TODAY, 900), confidence: "low", source: "ai" });
    expect(result.rows[0]).toMatchObject({ description: "Plåt · Ert art.nr BLT-10", deliveryDate: null, purchaseOrderRowId: null });
  });

  it("words the supplier checks for an order confirmation", () => {
    const result = interpretOrderConfirmationAi({ fields: sampleAiOrderConfirmationFields(), company, suppliers: [], today: TODAY, lines: [] });
    expect(result.checks).toContain("Ingen leverantör i registret har ordererkännandets organisationsnummer, momsnummer, bankgiro, plusgiro eller IBAN");
  });
});

describe("Tolka med AI through the app", () => {
  const authService = createAuthService(createAuthRepository(db), "unused", createAuditRepository(db));
  const PASSWORD = "correcthorsebattery";
  const TRUNCATE = sql`TRUNCATE supplier_order_confirmations, purchase_order_rows, purchase_orders, article_suppliers, supplier_contacts, suppliers,
    stock_transactions, articles, user_settings, users, audit_log CASCADE`;
  const fake = createFakeInvoiceInterpreter();
  let app: ReturnType<typeof buildApp>;
  let cookie: string;

  async function setSetting(key: string, value: string) {
    await db.insert(systemSettings).values({ key, value }).onConflictDoUpdate({ target: systemSettings.key, set: { value } });
  }
  function call(method: "GET" | "POST", url: string, payload?: unknown) {
    return app.inject({ method, url: `/api/v1${url}`, headers: { cookie, origin: "http://localhost" }, ...(payload !== undefined ? { payload: payload as object } : {}) });
  }
  function upload(data: Buffer, contentType: string, purchaseOrderId?: string) {
    const boundary = "----navocaitest";
    const payload = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="oe.jpg"\r\nContent-Type: ${contentType}\r\n\r\n`),
      data,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    return app.inject({
      method: "POST",
      url: `/api/v1/order-confirmations${purchaseOrderId ? `?purchaseOrderId=${purchaseOrderId}` : ""}`,
      payload,
      headers: { "content-type": `multipart/form-data; boundary=${boundary}`, cookie, origin: "http://localhost" },
    });
  }
  async function setup() {
    const [supplier] = await db.insert(suppliers).values({ supplierNumber: "L-OEAI", name: FAKE_SUPPLIER.name, orgNumber: FAKE_SUPPLIER.orgNumber, currency: "SEK" }).returning();
    const article = (await call("POST", "/articles", { articleNumber: "PL-1", name: "Plåt 2 mm", type: "purchased", active: true })).json();
    await db.insert(articleSuppliers).values({ articleId: article.id, supplierId: supplier!.id, supplierArticleNumber: "PL-200", isPrimary: true });
    const order = (await call("POST", "/purchase-orders", { supplierId: supplier!.id, expectedDeliveryDate: addDays(TODAY, 20) })).json();
    const row = (await call("POST", `/purchase-orders/${order.id}/rows`, { articleId: article.id, quantity: 10, unitPrice: 240 })).json();
    await db.update(purchaseOrders).set({ status: "sent" }).where(eq(purchaseOrders.id, order.id));
    return { supplier: supplier!, order, row };
  }

  beforeAll(async () => {
    app = buildApp(db, { invoiceInterpreters: fake.factory });
    await app.ready();
  });
  beforeEach(async () => {
    await db.execute(TRUNCATE);
    await db.delete(systemSettings).where(like(systemSettings.key, "invoice\\_scan\\_%"));
    fake.state.orderConfirmationFields = sampleAiOrderConfirmationFields();
    fake.state.error = null;
    fake.orderConfirmationCalls.length = 0;
    const email = `oeai-${crypto.randomUUID()}@example.com`;
    await authService.createUser({ email, password: PASSWORD, name: "Inköparen", role: "admin" });
    const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PASSWORD } });
    cookie = `session=${res.cookies.find((c) => c.name === "session")!.value}`;
  });
  afterAll(async () => {
    await app.close();
    await db.execute(TRUNCATE);
    await db.delete(systemSettings).where(like(systemSettings.key, "invoice\\_scan\\_%"));
  });

  it("is refused in läge Av, offered and run in läge Manuellt, and matches the order's row", async () => {
    const { order, row } = await setup();
    const created = (await upload(jpegImage(), "image/jpeg", order.id)).json().created[0];
    const off = await call("POST", `/order-confirmations/${created.id}/interpret`, { engine: "ai" });
    expect(off.statusCode).toBe(409);
    expect(off.json().code).toBe("order-confirmation-ai-not-configured");
    expect((await call("GET", `/order-confirmations/${created.id}`)).json().aiAvailable).toBe(false);

    await setSetting("invoice_scan_order_confirmation_ai_mode", "manual");
    await setSetting("invoice_scan_ai_api_key", "sk-test");
    fake.state.orderConfirmationFields = sampleAiOrderConfirmationFields({ deliveryDate: sure(addDays(TODAY, 12)) });
    const res = await call("POST", `/order-confirmations/${created.id}/interpret`, { engine: "ai" });
    expect(res.statusCode).toBe(200);
    const detail = res.json();
    expect(detail).toMatchObject({ aiAvailable: true, interpretedBy: "ai", aiError: null });
    expect(detail.result.supplierOrderNumber.value).toBe("SO-77812");
    expect(detail.result.deliveryDate.value).toBe(addDays(TODAY, 12));
    expect(detail.result.rows).toEqual([expect.objectContaining({ supplierArticleNumber: "PL-200", purchaseOrderRowId: row.id, quantity: 10, unitPrice: 250, confidence: "high" })]);
    expect(fake.orderConfirmationCalls).toHaveLength(1);
    expect(fake.orderConfirmationCalls[0]!.file.contentType).toBe("image/jpeg");
  });

  it("keeps the earlier result and says what went wrong when the AI fails", async () => {
    const { order } = await setup();
    await setSetting("invoice_scan_order_confirmation_ai_mode", "manual");
    await setSetting("invoice_scan_ai_api_key", "sk-test");
    const created = (await upload(jpegImage(), "image/jpeg", order.id)).json().created[0];
    fake.state.error = new InvoiceInterpreterError("rate_limited", null);
    const detail = (await call("POST", `/order-confirmations/${created.id}/interpret`, { engine: "ai" })).json();
    expect(detail.interpretedBy).toBe("rules");
    expect(detail.aiError).toMatch(/\S/);
  });

  it("runs automatically after an upload the rules could not read", async () => {
    const { order } = await setup();
    await setSetting("invoice_scan_order_confirmation_ai_mode", "fallback");
    await setSetting("invoice_scan_ai_api_key", "sk-test");
    const created = (await upload(jpegImage(), "image/jpeg", order.id)).json().created[0];
    let detail = (await call("GET", `/order-confirmations/${created.id}`)).json();
    for (let i = 0; i < 50 && detail.interpretedBy !== "ai"; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      detail = (await call("GET", `/order-confirmations/${created.id}`)).json();
    }
    expect(detail.interpretedBy).toBe("ai");
    expect(detail.result.purchaseOrderId.value).toBe(order.id);
    expect(fake.orderConfirmationCalls).toHaveLength(1);
  });
});
