import { describe, expect, it } from "vitest";
import Fastify from "fastify";
import { ZodError } from "zod";
import { planningRoutes } from "../src/modules/planning/routes/planning.routes.js";
import {
  ConfigurationNotAllowedError,
  ConfigurationRequiredError,
  DeliveryTimeChangedError,
  NothingToReserveError,
  SalesOrderNotFoundError,
  SalesOrderNotOpenError,
  type ApplyDeliveryTimeResult,
  type PlanningService,
} from "../src/modules/planning/service/planning.service.js";
import type { DeliveryTimeAnswer } from "../src/modules/planning/service/delivery-time-check.js";
import {
  LinkedOrderStatusError,
  LinkedRowArticleMismatchError,
  LinkedRowNotFoundError,
  LinkedRowNotManufacturedError,
} from "../src/modules/manufacturing/service/manufacturing.service.js";
import {
  ConfigurationNotAllowedError as SalesConfigurationNotAllowedError,
  ConfigurationRequiredError as SalesConfigurationRequiredError,
  RowConfigurationChangedError,
} from "../src/modules/sales/service/sales.errors.js";
import { InvalidStatusTransitionError } from "../src/modules/sales/service/sales.service.js";
import { ArticleIsTemplateError } from "../src/modules/article/service/article.service.js";
import { ConfiguratorInvalidConfigurationError, ConfiguratorNotToOrderModeError } from "../src/modules/configurator/service/configurator.errors.js";

// Route-level contract of POST /delivery-time-check/apply with a faked
// service — no database. The rules are covered by
// delivery-time-apply.integration.test.ts (Postgres); the access rule
// (DELIVERY_CHECK) by permissions-coverage.test.ts.

function buildApp(apply: PlanningService["applyDeliveryTime"]) {
  const app = Fastify();
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ code: "validation-failed" });
    throw err;
  });
  app.decorateRequest("user", undefined);
  app.addHook("preHandler", async (req) => {
    (req as unknown as { user: { id: string } }).user = { id: USER };
  });
  app.register(planningRoutes, { service: { applyDeliveryTime: apply } as PlanningService });
  return app;
}

const USER = crypto.randomUUID();
const id = () => crypto.randomUUID();
const result: ApplyDeliveryTimeResult = {
  deliveryDate: "2030-03-11",
  shipDate: "2030-03-11",
  deliveryDateSet: true,
  usesAlternatives: true,
  manufacturingOrders: [
    { id: id(), orderNumber: "TO-100", articleNumber: "BARN", quantity: 10, level: 2, salesOrderRowId: null, resourceSwitches: [] },
    {
      id: id(),
      orderNumber: "TO-101",
      articleNumber: "FAR",
      quantity: 10,
      level: 1,
      salesOrderRowId: id(),
      resourceSwitches: [{ sequenceNo: 10, fromWorkCenterId: id(), fromCode: "110", toWorkCenterId: id(), toCode: "120" }],
    },
  ],
  warnings: [],
};

describe("POST /delivery-time-check/apply (route, inject)", () => {
  it("200s with the result and passes the input and the user through", async () => {
    const salesOrderId = id();
    const app = buildApp(async (input, userId) => {
      expect([input, userId]).toEqual([{ salesOrderId, deliveryDate: "2030-03-11" }, USER]);
      return result;
    });
    const res = await app.inject({ method: "POST", url: "/delivery-time-check/apply", payload: { salesOrderId, deliveryDate: "2030-03-11" } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(result);
  });

  it("passes expectedOrders (the number of TOs the client showed) through", async () => {
    const salesOrderId = id();
    const app = buildApp(async (input) => {
      expect(input).toEqual({ salesOrderId, deliveryDate: "2030-03-11", expectedOrders: 2 });
      return result;
    });
    const res = await app.inject({
      method: "POST",
      url: "/delivery-time-check/apply",
      payload: { salesOrderId, deliveryDate: "2030-03-11", expectedOrders: 2 },
    });
    expect(res.statusCode).toBe(200);
  });

  it("passes useAlternatives (the date the client chose) through; left out it is not sent on", async () => {
    const salesOrderId = id();
    const seen: Record<string, unknown>[] = [];
    const app = buildApp(async (input) => {
      seen.push(input as unknown as Record<string, unknown>);
      return result;
    });
    for (const useAlternatives of [false, true, undefined]) {
      const res = await app.inject({
        method: "POST",
        url: "/delivery-time-check/apply",
        payload: { salesOrderId, deliveryDate: "2030-03-11", ...(useAlternatives === undefined ? {} : { useAlternatives }) },
      });
      expect(res.statusCode).toBe(200);
    }
    expect(seen).toEqual([
      { salesOrderId, deliveryDate: "2030-03-11", useAlternatives: false },
      { salesOrderId, deliveryDate: "2030-03-11", useAlternatives: true },
      { salesOrderId, deliveryDate: "2030-03-11" },
    ]);
    // Left out is no key at all, so the service's förval (true:
    // deliveryTimeAnswer's default) decides — never a false the schema put
    // there. The förval itself: the first reservation test in
    // delivery-time-apply-alternatives.test.ts.
    expect("useAlternatives" in seen[2]!).toBe(false);
  });

  it("passes setDeliveryDate and lockPlans (ordrarna mot datumet) through; left out they are not sent on", async () => {
    const salesOrderId = id();
    const seen: Record<string, unknown>[] = [];
    const app = buildApp(async (input) => {
      seen.push(input as unknown as Record<string, unknown>);
      return { ...result, deliveryDateSet: false };
    });
    for (const payload of [{ setDeliveryDate: false, lockPlans: false }, {}]) {
      const res = await app.inject({ method: "POST", url: "/delivery-time-check/apply", payload: { salesOrderId, deliveryDate: "2030-03-11", ...payload } });
      expect(res.statusCode).toBe(200);
      expect(res.json().deliveryDateSet).toBe(false);
    }
    // Left out: no key, so the service's förval (set and locked) decides.
    expect(seen).toEqual([{ salesOrderId, deliveryDate: "2030-03-11", setDeliveryDate: false, lockPlans: false }, { salesOrderId, deliveryDate: "2030-03-11" }]);
  });

  it.each([
    {},
    { salesOrderId: id(), deliveryDate: "2030-03-11", useAlternatives: "ja" },
    { salesOrderId: id(), deliveryDate: "2030-03-11", setDeliveryDate: "nej" },
    { salesOrderId: id(), deliveryDate: "2030-03-11", lockPlans: 0 },
    { salesOrderId: id() },
    { deliveryDate: "2030-03-11" },
    { salesOrderId: "nope", deliveryDate: "2030-03-11" },
    { salesOrderId: id(), deliveryDate: "2030-13-01" },
    { salesOrderId: id(), deliveryDate: "11/03/2030" },
    { salesOrderId: id(), deliveryDate: "2030-03-11", expectedOrders: -1 },
    { salesOrderId: id(), deliveryDate: "2030-03-11", expectedOrders: 1.5 },
    { salesOrderId: id(), deliveryDate: "2030-03-11", expectedOrders: "2" },
  ])("400s %o", async (payload) => {
    const res = await buildApp(async () => {
      throw new Error("the service must not be called");
    }).inject({ method: "POST", url: "/delivery-time-check/apply", payload });
    expect(res.statusCode).toBe(400);
  });

  it("409 delivery-time-changed carries the new check result in the body — the steps and the batches in days (#18)", async () => {
    const alternativeOf = { workCenterId: id(), workCenterCode: "110", workCenterName: "Kantpress", toDate: "2030-03-21" };
    const days = [
      { date: "2030-03-14", minutes: 480 },
      { date: "2030-03-15", minutes: 120 },
    ];
    const newResult: DeliveryTimeAnswer = {
      shipDate: "2030-03-18",
      deliveryDate: "2030-03-18",
      purchases: [],
      stockShortages: [],
      rows: [
        {
          key: id(),
          articleId: id(),
          articleNumber: "FAR",
          quantity: 10,
          readyDate: "2030-03-15",
          ordinaryReadyDate: "2030-03-22",
          chain: [
            {
              kind: "operation",
              articleNumber: "FAR",
              quantity: 10,
              sequenceNo: 10,
              description: null,
              workCenterCode: "120",
              workCenterName: "Kantpress 2",
              fromDate: "2030-03-14",
              toDate: "2030-03-15",
              days,
              date: "2030-03-15",
              alternativeOf,
            },
          ],
          notes: [],
        },
      ],
      notes: [],
      batches: [
        {
          key: "b1",
          rowKey: id(),
          level: 1,
          articleId: id(),
          articleNumber: "FAR",
          quantity: 10,
          readyDate: "2030-03-15",
          operations: [{ sequenceNo: 10, workCenterId: id(), workCenterCode: "120", workCenterName: "Kantpress 2", days, alternativeOf }],
        },
      ],
      usesAlternatives: true,
      ordinaryShipDate: "2030-03-25",
      ordinaryDeliveryDate: "2030-03-25",
    };
    const app = buildApp(async () => {
      throw new DeliveryTimeChangedError("2030-03-18", newResult);
    });
    const res = await app.inject({ method: "POST", url: "/delivery-time-check/apply", payload: { salesOrderId: id(), deliveryDate: "2030-03-11" } });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({
      code: "delivery-time-changed",
      error: "Läget har ändrats sedan kontrollen — det nya datumet är 2030-03-18",
      result: newResult,
    });
  });

  it("409 delivery-time-changed when the number of TOs changed, with the new result", async () => {
    const newResult = {
      shipDate: "2030-03-11",
      deliveryDate: "2030-03-11",
      rows: [],
      notes: [],
      batches: [],
      purchases: [],
      stockShortages: [],
      usesAlternatives: false,
      ordinaryShipDate: null,
      ordinaryDeliveryDate: null,
    };
    const app = buildApp(async () => {
      throw new DeliveryTimeChangedError("2030-03-11", newResult, { expected: 2, actual: 1 });
    });
    const res = await app.inject({
      method: "POST",
      url: "/delivery-time-check/apply",
      payload: { salesOrderId: id(), deliveryDate: "2030-03-11", expectedOrders: 2 },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({
      code: "delivery-time-changed",
      error: "Läget har ändrats sedan kontrollen — det skapas nu 1 tillverkningsordrar i stället för 2",
      result: newResult,
    });
  });

  // The manufacturing service's guards from the TO create path are mapped
  // exactly as POST /manufacturing-orders maps them (never a 500).
  it.each([
    [new SalesOrderNotFoundError("x"), 404, "sales-order-not-found"],
    [new LinkedRowNotFoundError("x"), 404, "linked-row-not-found"],
    [new SalesOrderNotOpenError("cancelled", "reserve"), 409, "sales-order-not-open"],
    [new NothingToReserveError(), 409, "nothing-to-reserve"],
    [new ConfigurationRequiredError("63000"), 409, "configuration-required"],
    [new SalesConfigurationRequiredError("63000"), 409, "configuration-required"],
    [new RowConfigurationChangedError(), 409, "row-configuration-changed"],
    [new InvalidStatusTransitionError("closed"), 409, "invalid-status-transition"],
    [new LinkedOrderStatusError("quote"), 409, "linked-order-status"],
    [new ArticleIsTemplateError("63000"), 409, "article-is-template"],
    [new ConfiguratorNotToOrderModeError(), 409, "configurator-not-to-order-mode"],
    [new ConfigurationNotAllowedError("1001"), 400, "configuration-not-allowed"],
    [new SalesConfigurationNotAllowedError("1001"), 400, "configuration-not-allowed"],
    [new LinkedRowNotManufacturedError(), 400, "linked-row-not-manufactured"],
    [new LinkedRowArticleMismatchError(), 400, "linked-row-article-mismatch"],
    [new ConfiguratorInvalidConfigurationError(["BREDD saknas"]), 400, "configurator-invalid-configuration"],
  ] as const)("maps %s", async (error, status, code) => {
    const app = buildApp(async () => {
      throw error;
    });
    const res = await app.inject({ method: "POST", url: "/delivery-time-check/apply", payload: { salesOrderId: id(), deliveryDate: "2030-03-11" } });
    expect(res.statusCode).toBe(status);
    expect(res.json().code).toBe(code);
  });
});
