import { createArticleSchema } from "@navet/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, asc, eq, sql } from "drizzle-orm";
import { auditLog, db, salesOrderRows, salesOrders } from "@navet/db";
import { buildApp } from "../src/app.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";
import { toPublicOrder, toPublicOrderRow } from "../src/modules/oauth/service/public-responses.js";
import { testArticleService } from "./helpers/services.js";
import { parsed } from "./helpers/parsed.js";

// Önskat leveransdatum på offert och kundorder (leveranstid mot kundens datum,
// etapp 3, migration 0250) through the real app: Leveransdatum follows the
// wish on a new order and a new row (promisedFollowsRequested), a PATCH never
// moves it, Skapa kundorder copies the wish, the row's change is logged, and
// Leveranstidskontrollen answers the wish beside Leveransdatum (`wish`).

const authService = createAuthService(createAuthRepository(db), "unused", createAuditRepository(db));
const PASSWORD = "correcthorsebattery";
const TRUNCATE = sql`TRUNCATE audit_log, sales_order_rows, sales_orders, customer_delivery_addresses, customers, articles, user_settings, users CASCADE`;

let app: ReturnType<typeof buildApp>;
let admin: string;

beforeAll(async () => {
  app = buildApp();
  await app.ready();
});
beforeEach(async () => {
  await db.execute(TRUNCATE);
  const email = `admin-${crypto.randomUUID()}@example.com`;
  await authService.createUser({ email, password: PASSWORD, name: "Admin", role: "admin" });
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PASSWORD } });
  expect(res.statusCode).toBe(200);
  admin = `session=${res.cookies.find((c) => c.name === "session")!.value}`;
});
afterAll(async () => {
  await app.close();
  await db.execute(TRUNCATE);
});

type Method = "GET" | "POST" | "PATCH";
const call = (method: Method, url: string, payload?: unknown) =>
  app.inject({ method, url: `/api/v1${url}`, headers: { cookie: admin }, ...(payload === undefined ? {} : { payload: payload as never }) });

async function makeArticle() {
  return testArticleService.createArticle(
    parsed(createArticleSchema, { articleNumber: `OD-${crypto.randomUUID().slice(0, 8)}`, name: "Diskbänk", type: "purchased", active: true })
  );
}

async function makeCustomer() {
  const res = await call("POST", "/customers", { name: "Kund AB" });
  expect(res.statusCode, res.body).toBe(201);
  return res.json() as { id: string };
}

type Created = { order: { id: string; orderNumber: string }; rows: { id: string }[] };
async function create(body: Record<string, unknown>, rows: Record<string, unknown>[] = [{}], confirm = false) {
  const customer = await makeCustomer();
  const article = await makeArticle();
  const res = await call("POST", "/quotes", {
    customerId: customer.id,
    rows: rows.map((r) => ({ articleId: article.id, quantity: 2, unitPrice: 100, ...r })),
    confirm,
    ...body,
  });
  expect(res.statusCode, res.body).toBe(201);
  return { article, ...(res.json() as Created) };
}

async function header(id: string) {
  const [row] = await db.select().from(salesOrders).where(eq(salesOrders.id, id));
  return row!;
}

async function rowsOf(orderId: string) {
  return db
    .select()
    .from(salesOrderRows)
    .where(eq(salesOrderRows.salesOrderId, orderId))
    .orderBy(asc(salesOrderRows.createdAt), asc(salesOrderRows.id));
}

describe("Önskat leveransdatum — Leveransdatum follows the wish on create", () => {
  it("a new order with only the wish gets it as Leveransdatum; rows follow their own wish", async () => {
    const { order } = await create({ requestedDeliveryDate: "2030-03-15" }, [
      {},
      { requestedDeliveryDate: "2030-03-20" },
      { requestedDeliveryDate: "2030-03-22", expectedDeliveryDate: "2030-03-25" },
    ]);
    expect(await header(order.id)).toMatchObject({ requestedDeliveryDate: "2030-03-15", expectedDeliveryDate: "2030-03-15" });
    expect((await rowsOf(order.id)).map((r) => [r.requestedDeliveryDate, r.expectedDeliveryDate])).toEqual([
      // null = follows the order's dates.
      [null, null],
      ["2030-03-20", "2030-03-20"],
      // An own Leveransdatum given with the wish stands.
      ["2030-03-22", "2030-03-25"],
    ]);
  });

  it("a row repeating the order's wish follows the order's Leveransdatum (an API client sending it on every row)", async () => {
    const { order, article } = await create({ requestedDeliveryDate: "2030-03-15", expectedDeliveryDate: "2030-03-18" }, [
      { requestedDeliveryDate: "2030-03-15" },
    ]);
    expect((await rowsOf(order.id)).map((r) => [r.requestedDeliveryDate, r.expectedDeliveryDate])).toEqual([["2030-03-15", null]]);
    const res = await call("POST", `/sales-orders/${order.id}/rows`, {
      articleId: article.id,
      quantity: 1,
      unitPrice: 100,
      requestedDeliveryDate: "2030-03-15",
      bumpRevision: false,
    });
    expect(res.json()).toMatchObject({ requestedDeliveryDate: "2030-03-15", expectedDeliveryDate: null });
  });

  it("a Leveransdatum given with the wish stands; without a wish nothing changes", async () => {
    const both = await create({ requestedDeliveryDate: "2030-03-15", expectedDeliveryDate: "2030-03-18" });
    expect(await header(both.order.id)).toMatchObject({ requestedDeliveryDate: "2030-03-15", expectedDeliveryDate: "2030-03-18" });
    const old = await create({ expectedDeliveryDate: "2030-03-18" });
    expect(await header(old.order.id)).toMatchObject({ requestedDeliveryDate: null, expectedDeliveryDate: "2030-03-18" });
  });

  it("a new row on the card follows its wish too, and GET returns the dates", async () => {
    const { order, article } = await create({ requestedDeliveryDate: "2030-03-15" });
    const res = await call("POST", `/sales-orders/${order.id}/rows`, {
      articleId: article.id,
      quantity: 1,
      unitPrice: 100,
      requestedDeliveryDate: "2030-04-01",
      bumpRevision: false,
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ requestedDeliveryDate: "2030-04-01", expectedDeliveryDate: "2030-04-01" });
    const got = await call("GET", `/sales-orders/${order.id}`);
    expect(got.json()).toMatchObject({ requestedDeliveryDate: "2030-03-15", expectedDeliveryDate: "2030-03-15" });
    const rows = await call("GET", `/sales-orders/${order.id}/rows`);
    const list = rows.json() as { requestedDeliveryDate: string | null }[] | { rows: { requestedDeliveryDate: string | null }[] };
    const all = Array.isArray(list) ? list : list.rows;
    expect(all.map((r) => r.requestedDeliveryDate)).toEqual([null, "2030-04-01"]);
  });
});

describe("Önskat leveransdatum — a PATCH never follows", () => {
  it("the header's wish changes alone; Leveransdatum only when sent", async () => {
    const { order } = await create({ requestedDeliveryDate: "2030-03-15" });
    const res = await call("PATCH", `/sales-orders/${order.id}`, { requestedDeliveryDate: "2030-03-20", bumpRevision: false });
    expect(res.statusCode, res.body).toBe(200);
    expect(await header(order.id)).toMatchObject({ requestedDeliveryDate: "2030-03-20", expectedDeliveryDate: "2030-03-15" });
    // The card sends both when Leveransdatum follows.
    await call("PATCH", `/sales-orders/${order.id}`, { requestedDeliveryDate: "2030-03-22", expectedDeliveryDate: "2030-03-22", bumpRevision: false });
    expect(await header(order.id)).toMatchObject({ requestedDeliveryDate: "2030-03-22", expectedDeliveryDate: "2030-03-22" });
    // null clears the wish.
    await call("PATCH", `/sales-orders/${order.id}`, { requestedDeliveryDate: null, bumpRevision: false });
    expect(await header(order.id)).toMatchObject({ requestedDeliveryDate: null, expectedDeliveryDate: "2030-03-22" });
  });

  it("a row's wish changes alone and row_updated logs it", async () => {
    const { order, rows } = await create({ requestedDeliveryDate: "2030-03-15" });
    const res = await call("PATCH", `/sales-orders/${order.id}/rows/${rows[0]!.id}`, { requestedDeliveryDate: "2030-03-25", bumpRevision: false });
    expect(res.statusCode, res.body).toBe(200);
    expect((await rowsOf(order.id))[0]).toMatchObject({ requestedDeliveryDate: "2030-03-25", expectedDeliveryDate: null });
    const [logged] = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityId, order.orderNumber), eq(auditLog.action, "row_updated")));
    expect(logged!.detail).toMatchObject({ before: { requestedDeliveryDate: null }, after: { requestedDeliveryDate: "2030-03-25" } });
    // The other date is not logged when it did not change.
    expect((logged!.detail as { after: Record<string, unknown> }).after).not.toHaveProperty("expectedDeliveryDate");
  });

  it("a bad date is 400", async () => {
    const { order } = await create({});
    const res = await call("PATCH", `/sales-orders/${order.id}`, { requestedDeliveryDate: "15 mars", bumpRevision: false });
    expect(res.statusCode).toBe(400);
  });
});

describe("Önskat leveransdatum — Skapa kundorder and the API clients", () => {
  it("the order made from a quote keeps the wishes", async () => {
    const { order: quote } = await create({ requestedDeliveryDate: "2030-03-15", expectedDeliveryDate: "2030-03-18" }, [
      { requestedDeliveryDate: "2030-03-20" },
    ]);
    const res = await call("POST", `/sales-orders/${quote.id}/create-order`);
    expect(res.statusCode, res.body).toBe(201);
    const made = res.json() as { id: string };
    expect(await header(made.id)).toMatchObject({ requestedDeliveryDate: "2030-03-15", expectedDeliveryDate: "2030-03-18" });
    expect((await rowsOf(made.id)).map((r) => [r.requestedDeliveryDate, r.expectedDeliveryDate])).toEqual([["2030-03-20", "2030-03-20"]]);
  });

  it("the OAuth responses carry the wish", async () => {
    const { order } = await create({ requestedDeliveryDate: "2030-03-15" }, [{ requestedDeliveryDate: "2030-03-20" }]);
    const got = (await call("GET", `/sales-orders/${order.id}`)).json() as Parameters<typeof toPublicOrder>[0];
    expect(toPublicOrder(got).requestedDeliveryDate).toBe("2030-03-15");
    const [row] = await rowsOf(order.id);
    expect(toPublicOrderRow({ ...row!, calculatedPrice: false } as Parameters<typeof toPublicOrderRow>[0]).requestedDeliveryDate).toBe("2030-03-20");
  });
});

describe("Önskat leveransdatum — Leveranstidskontrollen", () => {
  type Answer = { promise?: { date: string | null }; wish?: { date: string | null; rows: { key: string; date: string }[] } };
  it("answers the wish beside Leveransdatum when they differ, read from the order", async () => {
    const { order, rows } = await create({ requestedDeliveryDate: "2030-03-15", expectedDeliveryDate: "2030-03-18" }, [{}], true);
    const res = await call("POST", "/delivery-time-check", { salesOrderId: order.id });
    expect(res.statusCode, res.body).toBe(200);
    const answer = res.json() as Answer;
    expect(answer.promise?.date).toBe("2030-03-18");
    expect(answer.wish?.date).toBe("2030-03-15");
    expect(answer.wish?.rows.map((r) => r.key)).toEqual([rows[0]!.id]);
  });

  it("a row's own wish wins over the order's; equal dates give no wish", async () => {
    const own = await create({ requestedDeliveryDate: "2030-03-15", expectedDeliveryDate: "2030-03-18" }, [{ requestedDeliveryDate: "2030-03-25", expectedDeliveryDate: "2030-03-18" }], true);
    const answer = (await call("POST", "/delivery-time-check", { salesOrderId: own.order.id })).json() as Answer;
    expect(answer.wish?.rows.map((r) => r.date)).toEqual(["2030-03-25"]);
    const same = await create({ requestedDeliveryDate: "2030-03-15" }, [{}], true);
    const none = (await call("POST", "/delivery-time-check", { salesOrderId: same.order.id })).json() as Answer;
    expect(none.promise?.date).toBe("2030-03-15");
    expect(none.wish).toBeUndefined();
  });

  it("the form's request: the wish on the header, a row's own wins", async () => {
    const customer = await makeCustomer();
    const article = await makeArticle();
    const res = await call("POST", "/delivery-time-check", {
      customerId: customer.id,
      promisedDate: "2030-03-18",
      requestedDate: "2030-03-15",
      rows: [
        { articleId: article.id, quantity: 1 },
        { articleId: article.id, quantity: 1, requestedDate: "2030-03-25" },
      ],
    });
    expect(res.statusCode, res.body).toBe(200);
    expect((res.json() as Answer).wish?.rows.map((r) => r.date)).toEqual(["2030-03-15", "2030-03-25"]);
  });
});
