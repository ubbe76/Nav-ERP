import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  applyDeliveryTimeSchema,
  applySalesFollowUpSchema,
  salesFollowUpQuerySchema,
  createSupplySchema,
  createManufacturingSupplySchema,
  manufacturingSupplyQuerySchema,
  supplyPreviewQuerySchema,
  articleForecastUpdateSchema,
  articleOverviewQuerySchema,
  capacityQuerySchema,
  componentMovesSchema,
  coRunSchema,
  createPlanningOrdersSchema,
  dayPlanOrdersQuerySchema,
  dayPlanQuerySchema,
  deliveryTimeCheckSchema,
  dueDateSuggestionQuerySchema,
  listAbcQuerySchema,
  listRequirementsQuerySchema,
  missingComponentsSchema,
  moveOperationSchema,
  replanStructurePreviewSchema,
  replanStructureSchema,
  runPlanPdfQuerySchema,
  runPlanOrderSchema,
  runPlanQuerySchema,
  structureQuerySchema,
  unlockOrdersSchema,
  type CoRunInput,
  type MoveOperationInput,
} from "@navet/shared";
import { registerListCsvRoute } from "../../system/routes/csv-export.js";
import { abcExportColumns, requirementsExportColumns } from "../service/export-columns.js";
import {
  ArticleNotFoundError,
  ComponentMoveChangedError,
  CoRunChangedError,
  ForecastMonthOutsideHorizonError,
  InvalidStatusTransitionError,
  ManufacturingOrderNotFoundError,
  PurchaseOrderNotFoundError,
  MissingComponentsChangedError,
  NothingToCreateError,
  ConfigurationNotAllowedError,
  ConfigurationRequiredError,
  CustomerNotFoundError,
  DayPlanDateOutOfRangeError,
  DeliveryTimeChangedError,
  NothingToReserveError,
  NothingToSupplyError,
  SupplyChangedError,
  OperationNotFoundError,
  OperationNotPlannableError,
  OperationPlanChangedError,
  PlanDateInPastError,
  PlanDateNoCapacityError,
  ReplanStructureChangedError,
  ReplanStructureNotPlannableError,
  RunPlanOrderChangedError,
  RunPlanSubcontractResourceError,
  SalesFollowUpChangedError,
  SalesFollowUpChoiceInvalidError,
  SalesOrderNotFoundError,
  SalesOrderNotOpenError,
  type AbcList,
  type AbcRow,
  type PlanningService,
} from "../service/planning.service.js";
import {
  LinkedOrderStatusError,
  LinkedRowArticleMismatchError,
  LinkedRowNotFoundError,
  LinkedRowNotManufacturedError,
  WorkCenterNotFoundError,
} from "../../manufacturing/service/manufacturing.service.js";
import { contentDisposition } from "../../system/service/content-disposition.js";
import { ArticleIsTemplateError } from "../../article/service/article.service.js";
// The sales module's configuration errors — the manufacturing service throws
// these (not planning's own classes of the same name) from prepareCreate.
import {
  ConfigurationNotAllowedError as SalesConfigurationNotAllowedError,
  ConfigurationRequiredError as SalesConfigurationRequiredError,
  RowConfigurationChangedError,
} from "../../sales/service/sales.errors.js";
import { ConfiguratorInvalidConfigurationError, ConfiguratorModeChangedError, ConfiguratorNotToOrderModeError } from "../../configurator/service/configurator.errors.js";
import {
  InvalidStatusTransitionError as SalesStatusError,
  OverDeliveryError,
  RowHasDeliveriesError,
  RowHasInvoiceRowsError,
  SalesOrderNotFoundError as SalesModuleOrderNotFoundError,
  SalesOrderRowNotFoundError,
} from "../../sales/service/sales.service.js";
import { RowHasManufacturingOrdersError, SalesOrderCancelHasDeliveriesError } from "../../sales/service/sales.errors.js";
import {
  InvalidStatusTransitionError as PurchaseStatusError,
  OverReceiptError,
  PurchaseOrderNotFoundError as PurchaseModuleOrderNotFoundError,
  PurchaseOrderRowHasDispatchesError,
  PurchaseOrderRowNotFoundError,
  RowHasReceiptsError,
} from "../../purchase/service/purchase.service.js";
import { errorBody } from "../../system/service/error-body.js";
import { satisfiesRule } from "@navet/shared";
import {
  articleCardWrite,
  canSeePrices,
  DELIVERY_CHECK,
  MO_PROPOSAL_WRITE,
  MO_READ,
  OVERVIEW_READ,
  PLANNING_ORDERS,
  SALES_FOLLOW_UP_WRITE,
  SUPPLY_READ,
} from "../../auth/middleware/access-rules.js";
import { ForbiddenError } from "../../auth/middleware/permission.middleware.js";
import { ExchangeRateUnavailableError } from "../../system/service/exchange-rates.js";
import { SupplierNotFoundError as PurchaseSupplierNotFoundError } from "../../purchase/service/purchase.service.js";
import { ArticleNotFoundError as PurchaseArticleNotFoundError } from "../../article/service/article.service.js";

// Skapa saknade halvfabrikat and Skapa det som saknas on the TO card: the
// TO-creating write's error mapping (404 TO, 409 changed/status/nothing and
// the manufacturing service's own refusals as POST
// /delivery-time-check/apply maps them).
function componentOrderError(err: unknown): { status: number; body: object } | null {
  if (err instanceof ManufacturingOrderNotFoundError || err instanceof LinkedRowNotFoundError) return { status: 404, body: errorBody(err) };
  if (err instanceof MissingComponentsChangedError) return { status: 409, body: { ...errorBody(err), result: err.result } };
  if (err instanceof InvalidStatusTransitionError) return { status: 409, body: { ...errorBody(err), orderNumber: err.orderNumber } };
  if (
    err instanceof NothingToCreateError ||
    err instanceof ConfiguratorModeChangedError ||
    err instanceof LinkedOrderStatusError ||
    err instanceof ArticleIsTemplateError ||
    err instanceof SalesConfigurationRequiredError ||
    err instanceof ConfiguratorNotToOrderModeError
  ) {
    return { status: 409, body: errorBody(err) };
  }
  if (
    err instanceof SalesConfigurationNotAllowedError ||
    err instanceof LinkedRowArticleMismatchError ||
    err instanceof LinkedRowNotManufacturedError
  ) {
    return { status: 400, body: errorBody(err) };
  }
  if (err instanceof ConfiguratorInvalidConfigurationError) {
    return { status: 400, body: { ...errorBody(err), details: err.details } };
  }
  return null;
}

// The reservation's error mapping — shared by POST /delivery-time-check/apply
// and Skapa det som saknas (the same TO creation, the same guards).
function reservationError(err: unknown): { status: number; body: ReturnType<typeof errorBody> | (ReturnType<typeof errorBody> & { details: unknown }) } | null {
  if (
    err instanceof ArticleNotFoundError ||
    err instanceof CustomerNotFoundError ||
    err instanceof SalesOrderNotFoundError ||
    err instanceof LinkedRowNotFoundError
  ) {
    return { status: 404, body: errorBody(err) };
  }
  if (
    err instanceof SalesOrderNotOpenError ||
    err instanceof NothingToReserveError ||
    err instanceof ConfigurationRequiredError ||
    // The manufacturing service's own guards on the linked row (the row
    // was reconfigured meanwhile, the order's status, the template's
    // mode) — mapped exactly as POST /manufacturing-orders maps them —
    // and the sales header's status guard.
    err instanceof RowConfigurationChangedError ||
    err instanceof ConfiguratorModeChangedError ||
    err instanceof LinkedOrderStatusError ||
    err instanceof ArticleIsTemplateError ||
    err instanceof SalesConfigurationRequiredError ||
    err instanceof ConfiguratorNotToOrderModeError ||
    err instanceof SalesStatusError
  ) {
    return { status: 409, body: errorBody(err) };
  }
  if (
    err instanceof ConfigurationNotAllowedError ||
    err instanceof SalesConfigurationNotAllowedError ||
    err instanceof LinkedRowArticleMismatchError ||
    err instanceof LinkedRowNotManufacturedError
  ) {
    return { status: 400, body: errorBody(err) };
  }
  if (err instanceof ConfiguratorInvalidConfigurationError) {
    return { status: 400, body: { ...errorBody(err), details: err.details } };
  }
  return null;
}

export async function planningRoutes(app: FastifyInstance, opts: { service: PlanningService }) {
  const { service } = opts;

  // Inköpsförslag and Tillverkningsförslag (the one calculation, ?area=) —
  // fully derived at read time, nothing stored.
  app.get("/planning/requirements", async (req) => {
    const query = listRequirementsQuerySchema.parse(req.query);
    return service.listRequirements(query);
  });

  registerListCsvRoute(app, {
    path: "/planning/requirements/csv",
    querySchema: listRequirementsQuerySchema,
    // The file is named after the routine it was exported from.
    filenameBase: (query) =>
      query.area === "purchase" ? "inkopsforslag" : query.area === "manufacture" ? "tillverkningsforslag" : "forslag",
    columns: requirementsExportColumns,
    // One line per proposal (tidsfasade förslag).
    fetch: (query) => service.listRequirementsForExport(query),
  });

  // ABC-klassning (#10, etapp 2): derived at every read like the
  // behovsberäkning and read with the module's rule (office) like it — the
  // page is a planning analysis with values, not something the workshop
  // profile needs (the article register shows the class alone under
  // OVERVIEW_READ). Prices are office data: without canSeePrices the price
  // columns are nulled (same response shape, like GET /articles) and the
  // CSV leaves them out.
  type PriceHidden<T, K extends keyof T> = Omit<T, K> & { [P in K]: null };
  type AbcRowWithoutPrices = PriceHidden<AbcRow, "standardCost" | "value" | "share" | "cumulativeShare">;
  type AbcListWithoutPrices = Omit<AbcList, "rows" | "summary"> & {
    rows: AbcRowWithoutPrices[];
    summary: PriceHidden<AbcList["summary"][number], "value" | "share">[];
  };
  const hideAbcPrices = (list: AbcList): AbcListWithoutPrices => ({
    ...list,
    rows: list.rows.map((r) => ({ ...r, standardCost: null, value: null, share: null, cumulativeShare: null })),
    summary: list.summary.map((s) => ({ ...s, value: null, share: null })),
  });
  app.get("/planning/abc", async (req) => {
    const list = await service.listAbc(listAbcQuerySchema.parse(req.query));
    return canSeePrices(req.user!) ? list : hideAbcPrices(list);
  });

  registerListCsvRoute(app, {
    path: "/planning/abc/csv",
    querySchema: listAbcQuerySchema,
    filenameBase: "abc-analys",
    columns: (req) => abcExportColumns(canSeePrices(req.user!)),
    fetch: (query) => service.listAbc(query),
  });

  // Artikelöversikt — per-article subresource served from the module that
  // owns the data (precedent: /articles/:id/suppliers in purchase,
  // /articles/:id/routing in manufacturing). Read-only and fully derived.
  // ?planned=true adds the behovsberäkning's derived demand and proposals
  // (no prices — the same read rule as the firm overview).
  app.get<{ Params: { id: string } }>("/articles/:id/overview", { config: { access: OVERVIEW_READ } }, async (req, reply) => {
    const { planned } = articleOverviewQuerySchema.parse(req.query);
    try {
      return await service.getArticleOverview(req.params.id, { planned });
    } catch (err) {
      if (err instanceof ArticleNotFoundError) return reply.code(404).send(errorBody(err));
      throw err;
    }
  });

  // Prognos (#10): the article's forecast picture (history, average, one row
  // per horizon month) — read like the artikelöversikt it is derived with.
  app.get<{ Params: { id: string } }>("/articles/:id/forecast", { config: { access: OVERVIEW_READ } }, async (req, reply) => {
    try {
      return await service.getArticleForecast(req.params.id);
    } catch (err) {
      if (err instanceof ArticleNotFoundError) return reply.code(404).send(errorBody(err));
      throw err;
    }
  });

  // The own quantities per month (the article card's Prognos card): a write
  // under /articles, so the Artiklar menu may make it as well as the module's
  // own (tillverkning). 400 forecast-month-outside-horizon, 404 for the article.
  app.put<{ Params: { id: string } }>(
    "/articles/:id/forecast",
    { config: { access: articleCardWrite(["tillverkning"]) } },
    async (req, reply) => {
      const input = articleForecastUpdateSchema.parse(req.body);
      try {
        return await service.updateArticleForecast(req.params.id, input, req.user?.id ?? null);
      } catch (err) {
        if (err instanceof ArticleNotFoundError) return reply.code(404).send(errorBody(err));
        if (err instanceof ForecastMonthOutsideHorizonError) return reply.code(400).send({ ...errorBody(err), month: err.month });
        throw err;
      }
    }
  );

  // Till på inköpsordern (KO → TO → inköp, etapp 3): what each open IO row
  // covers. The module's read (office) — the same as the IO card's.
  app.get<{ Params: { id: string } }>("/purchase-orders/:id/coverage", async (req, reply) => {
    try {
      return await service.getPurchaseOrderCoverage(req.params.id);
    } catch (err) {
      if (err instanceof PurchaseOrderNotFoundError) return reply.code(404).send(errorBody(err));
      throw err;
    }
  });

  // Pegging (#9): the TO card's Täcks av / Går till. MO_READ like the TO
  // card itself (the workshop profile sees it; no prices in the answer).
  app.get<{ Params: { id: string } }>("/manufacturing-orders/:id/coverage", { config: { access: MO_READ } }, async (req, reply) => {
    try {
      return await service.getManufacturingOrderCoverage(req.params.id);
    } catch (err) {
      if (err instanceof ManufacturingOrderNotFoundError) return reply.code(404).send(errorBody(err));
      throw err;
    }
  });

  // Flytta halvfabrikaten (pegging #9): the chosen TOs' due dates, all or
  // nothing. Module default write = tillverkning. 409 component-move-changed
  // carries which TO and the dates; 409 invalid-status-transition a TO that
  // is no longer open; 404 for the parent or a listed TO that does not exist.
  app.post<{ Params: { id: string } }>("/manufacturing-orders/:id/component-moves", async (req, reply) => {
    const input = componentMovesSchema.parse(req.body);
    try {
      return await service.moveComponentOrders(req.params.id, input, req.user!.id);
    } catch (err) {
      if (err instanceof ManufacturingOrderNotFoundError) return reply.code(404).send(errorBody(err));
      if (err instanceof ComponentMoveChangedError) {
        return reply
          .code(409)
          .send({ ...errorBody(err), orderNumber: err.orderNumber, expectedDueDate: err.expectedDueDate, currentDueDate: err.currentDueDate });
      }
      if (err instanceof InvalidStatusTransitionError) return reply.code(409).send({ ...errorBody(err), orderNumber: err.orderNumber });
      throw err;
    }
  });

  // Skapa saknade halvfabrikat (pegging #9): the preview — the TOs that
  // would cover what the TO's material needs are left without, the whole
  // structure down. MO_READ like the card (no prices in it).
  app.get<{ Params: { id: string } }>("/manufacturing-orders/:id/missing-components", { config: { access: MO_READ } }, async (req, reply) => {
    try {
      return await service.getMissingComponents(req.params.id);
    } catch (err) {
      if (err instanceof ManufacturingOrderNotFoundError) return reply.code(404).send(errorBody(err));
      throw err;
    }
  });

  // Skapa saknade halvfabrikat: the create, all or nothing, under the
  // production_plan lock. Module default write = tillverkning. 409
  // missing-components-changed carries the fresh preview in `result`; 409
  // nothing-to-create when nothing is left; 409 invalid-status-transition for
  // a parent that is no longer open; the manufacturing service's own
  // refusals mapped as POST /delivery-time-check/apply maps them.
  app.post<{ Params: { id: string } }>("/manufacturing-orders/:id/missing-components", async (req, reply) => {
    const input = missingComponentsSchema.parse(req.body);
    try {
      return await service.createMissingComponents(req.params.id, input, req.user!.id);
    } catch (err) {
      const mapped = componentOrderError(err);
      if (mapped) return reply.code(mapped.status).send(mapped.body);
      throw err;
    }
  });

  // Skapa det som saknas on the TO card (KO → TO → inköp, etapp 2): GET the
  // preview — the semi-finished TOs, the bought material and the lego
  // operations per supplier (Inköp or Tillverkning: the planner and the
  // purchaser; no prices in it). POST: ONE transaction
  // (planningService.createManufacturingOrderSupply). A TO needs
  // Tillverkning, an IO Inköp or Tillverkning — the whole call is refused
  // (403, nothing made) when `expected` holds something the user may not
  // make. 409 supply-changed carries the fresh preview in `result`.
  app.get<{ Params: { id: string } }>("/manufacturing-orders/:id/supply", { config: { access: PLANNING_ORDERS } }, async (req, reply) => {
    const query = manufacturingSupplyQuerySchema.parse(req.query);
    try {
      return await service.getManufacturingOrderSupply(req.params.id, query);
    } catch (err) {
      if (err instanceof ManufacturingOrderNotFoundError) return reply.code(404).send(errorBody(err));
      throw err;
    }
  });

  app.post<{ Params: { id: string } }>("/manufacturing-orders/:id/supply", { config: { access: PLANNING_ORDERS } }, async (req, reply) => {
    const input = createManufacturingSupplySchema.parse(req.body);
    const makesOrders = input.expected.orders.length > 0 || input.refills.some((r) => r.kind === "manufacture");
    if (makesOrders && !satisfiesRule(req.user!, MO_PROPOSAL_WRITE)) return reply.code(403).send(errorBody(new ForbiddenError()));
    try {
      return reply.code(201).send(await service.createManufacturingOrderSupply(req.params.id, input, req.user!.id));
    } catch (err) {
      if (err instanceof SupplyChangedError) return reply.code(409).send({ ...errorBody(err), result: err.result });
      if (err instanceof NothingToSupplyError) return reply.code(409).send(errorBody(err));
      if (err instanceof ExchangeRateUnavailableError) {
        return reply.code(409).send({ ...errorBody(err), currency: err.currency, date: err.date });
      }
      if (err instanceof PurchaseSupplierNotFoundError || err instanceof PurchaseArticleNotFoundError) return reply.code(404).send(errorBody(err));
      const mapped = componentOrderError(err);
      if (mapped) return reply.code(mapped.status).send(mapped.body);
      throw err;
    }
  });

  // Färdigdatumsförslag for a new TO — read by the Ny tillverkningsorder
  // form and the KO row's Skapa TO dialog. { suggestion: null } when the
  // article has no uncovered dated demand.
  app.get<{ Params: { id: string } }>("/articles/:id/due-date-suggestion", async (req, reply) => {
    const query = dueDateSuggestionQuerySchema.parse(req.query);
    try {
      return { suggestion: await service.suggestManufacturingDueDate(req.params.id, query) };
    } catch (err) {
      if (err instanceof ArticleNotFoundError) return reply.code(404).send(errorBody(err));
      throw err;
    }
  });

  // Leveranstidskontroll — reads only (nothing is booked), a POST because
  // the rows travel in the body.
  app.post("/delivery-time-check", { config: { access: DELIVERY_CHECK, readOnlySafe: true } }, async (req, reply) => {
    const input = deliveryTimeCheckSchema.parse(req.body);
    try {
      return await service.checkDeliveryTime(input);
    } catch (err) {
      if (
        err instanceof ArticleNotFoundError ||
        err instanceof CustomerNotFoundError ||
        err instanceof SalesOrderNotFoundError
      ) {
        return reply.code(404).send(errorBody(err));
      }
      if (err instanceof ConfigurationRequiredError || err instanceof SalesOrderNotOpenError) {
        return reply.code(409).send(errorBody(err));
      }
      if (err instanceof ConfigurationNotAllowedError) return reply.code(400).send(errorBody(err));
      throw err;
    }
  });

  // Leveransläge: will the order's rows leave on the day they were
  // promised (derived from the pegging at every read, nothing stored).
  // DELIVERY_CHECK like the Leveranstidskontroll — the seller and the
  // planner ask the same question; a GET, so a read-only account may ask
  // too. No prices in the answer.
  app.get<{ Params: { id: string } }>("/sales-orders/:id/delivery-outlook", { config: { access: DELIVERY_CHECK } }, async (req, reply) => {
    try {
      return await service.getSalesOrderDeliveryOutlook(req.params.id);
    } catch (err) {
      if (err instanceof SalesOrderNotFoundError) return reply.code(404).send(errorBody(err));
      throw err;
    }
  });

  // Reservationen — Skapa tillverkningsordrar för det som saknas: the check
  // run again under the production_plan lock, one TO per shortage batch
  // planned in the days it booked, and the KO's Förväntat leveransdatum.
  // Access: DELIVERY_CHECK, although this WRITES (KO date, TOs) — the
  // point is that the seller promises a date that holds; the KO status
  // guard and the manufacturing service's own rules are the double check.
  // 409 delivery-time-changed carries the new result in `result`.
  app.post("/delivery-time-check/apply", { config: { access: DELIVERY_CHECK } }, async (req, reply) => {
    const input = applyDeliveryTimeSchema.parse(req.body);
    try {
      return await service.applyDeliveryTime(input, req.user!.id);
    } catch (err) {
      if (err instanceof DeliveryTimeChangedError) return reply.code(409).send({ ...errorBody(err), result: err.result });
      const mapped = reservationError(err);
      if (mapped) return reply.code(mapped.status).send(mapped.body);
      throw err;
    }
  });

  // Skapa det som saknas (KO → TO → inköp, etapp 1). GET: the preview
  // (DELIVERY_CHECK or Inköp — the seller, the planner and the purchaser
  // read the same order; no prices in the answer). POST: ONE transaction
  // (planningService.createSupply). Access: a TO needs Försäljning or
  // Tillverkning (the reservation's rule), an IO Inköp or Tillverkning (Skapa
  // ordrar's) — the whole call is refused (403, nothing made) when the
  // dialog's `expected` holds something the user may not make, so a seller
  // never buys and a purchaser never makes a TO. 409 supply-changed carries
  // the fresh preview in `result`.
  app.get<{ Params: { id: string } }>("/sales-orders/:id/supply", { config: { access: SUPPLY_READ } }, async (req, reply) => {
    const query = supplyPreviewQuerySchema.parse(req.query);
    try {
      return await service.getSalesOrderSupply(req.params.id, query);
    } catch (err) {
      const mapped = reservationError(err);
      if (mapped) return reply.code(mapped.status).send(mapped.body);
      throw err;
    }
  });

  app.post<{ Params: { id: string } }>("/sales-orders/:id/supply", { config: { access: SUPPLY_READ } }, async (req, reply) => {
    const input = createSupplySchema.parse(req.body);
    const makesOrders = input.expected.orders.length > 0;
    const buys = input.expected.purchases.length > 0 || input.expected.lego.length > 0 || input.refills.some((r) => r.kind === "purchase");
    const refillsMake = input.refills.some((r) => r.kind === "manufacture");
    if (
      (makesOrders && !satisfiesRule(req.user!, DELIVERY_CHECK)) ||
      (buys && !satisfiesRule(req.user!, PLANNING_ORDERS)) ||
      (refillsMake && !satisfiesRule(req.user!, MO_PROPOSAL_WRITE))
    ) {
      return reply.code(403).send(errorBody(new ForbiddenError()));
    }
    try {
      return reply.code(201).send(await service.createSupply(req.params.id, input, req.user!.id));
    } catch (err) {
      if (err instanceof SupplyChangedError) return reply.code(409).send({ ...errorBody(err), result: err.result });
      if (err instanceof NothingToSupplyError) return reply.code(409).send(errorBody(err));
      // Valuta: no rate today for a new draft's currency.
      if (err instanceof ExchangeRateUnavailableError) {
        return reply.code(409).send({ ...errorBody(err), currency: err.currency, date: err.date });
      }
      if (err instanceof PurchaseSupplierNotFoundError || err instanceof PurchaseArticleNotFoundError) return reply.code(404).send(errorBody(err));
      const mapped = reservationError(err);
      if (mapped) return reply.code(mapped.status).send(mapped.body);
      throw err;
    }
  });

  // Kundorderns ändringar följer med (KO → TO → inköp etapp 5). GET: what
  // was made for one row (?rowId=) or the whole order — the linked TOs and
  // the halvfabrikat and IO rows under them, the reductions after Antal
  // ner, the replans after a new date (SUPPLY_READ, no prices). POST: the
  // row removed or the order cancelled in ONE transaction with the chosen
  // TOs cancelled and Utkast IO rows removed (SALES_FOLLOW_UP_WRITE; a TO
  // to cancel also needs MO_PROPOSAL_WRITE, an IO row PLANNING_ORDERS — the
  // whole call is refused with 403 otherwise). 409 sales-follow-up-changed
  // carries the fresh follow-up in `result`.
  app.get<{ Params: { id: string } }>("/sales-orders/:id/follow-up", { config: { access: SUPPLY_READ } }, async (req, reply) => {
    const query = salesFollowUpQuerySchema.parse(req.query);
    try {
      return await service.getSalesFollowUp(req.params.id, query.rowId ?? null);
    } catch (err) {
      if (err instanceof SalesOrderNotFoundError) return reply.code(404).send(errorBody(err));
      throw err;
    }
  });

  app.post<{ Params: { id: string } }>("/sales-orders/:id/follow-up", { config: { access: SALES_FOLLOW_UP_WRITE } }, async (req, reply) => {
    const input = applySalesFollowUpSchema.parse(req.body);
    if (
      (input.cancelOrderIds.length > 0 && !satisfiesRule(req.user!, MO_PROPOSAL_WRITE)) ||
      (input.removePurchaseRowIds.length > 0 && !satisfiesRule(req.user!, PLANNING_ORDERS))
    ) {
      return reply.code(403).send(errorBody(new ForbiddenError()));
    }
    try {
      return await service.applySalesFollowUp(req.params.id, input, req.user!.id);
    } catch (err) {
      if (err instanceof SalesFollowUpChangedError) return reply.code(409).send({ ...errorBody(err), result: err.result });
      if (err instanceof SalesFollowUpChoiceInvalidError) return reply.code(400).send(errorBody(err));
      if (
        err instanceof SalesOrderNotFoundError ||
        err instanceof SalesModuleOrderNotFoundError ||
        err instanceof SalesOrderRowNotFoundError ||
        err instanceof PurchaseModuleOrderNotFoundError ||
        err instanceof PurchaseOrderRowNotFoundError
      ) {
        return reply.code(404).send(errorBody(err));
      }
      if (
        err instanceof SalesStatusError ||
        err instanceof OverDeliveryError ||
        err instanceof RowHasDeliveriesError ||
        err instanceof RowHasInvoiceRowsError ||
        err instanceof RowHasManufacturingOrdersError ||
        err instanceof SalesOrderCancelHasDeliveriesError ||
        err instanceof PurchaseStatusError ||
        err instanceof OverReceiptError ||
        err instanceof RowHasReceiptsError ||
        err instanceof PurchaseOrderRowHasDispatchesError
      ) {
        return reply.code(409).send(errorBody(err));
      }
      throw err;
    }
  });

  // Beläggning (E2) — whole capacity matrix, derived at read time.
  app.get("/planning/capacity", async (req) => {
    const query = capacityQuerySchema.parse(req.query);
    return service.getCapacity(query);
  });

  // Körplan — a resource's coming work, derived at read time. Read like a
  // TO (MO_READ: the office, the terminal and Tillverkningsorder i läsläge);
  // no price data. Without workCenterId the answer only carries the resource
  // picker's stations, so the picker needs no other route.
  app.get("/planning/run-plan", { config: { access: MO_READ } }, async (req, reply) => {
    const query = runPlanQuerySchema.parse(req.query);
    try {
      const plan = await service.getRunPlan(query);
      if (!plan) return reply.code(404).send(errorBody(new WorkCenterNotFoundError(query.workCenterId!)));
      return plan;
    } catch (err) {
      if (err instanceof RunPlanSubcontractResourceError) return reply.code(400).send(errorBody(err));
      throw err;
    }
  });

  // The same selection as a PDF (A4 landscape) — Skriv ut.
  app.get("/planning/run-plan/pdf", { config: { access: MO_READ } }, async (req, reply) => {
    const query = runPlanPdfQuerySchema.parse(req.query);
    try {
      const pdf = await service.getRunPlanPdf(query);
      if (!pdf) return reply.code(404).send(errorBody(new WorkCenterNotFoundError(query.workCenterId)));
      reply.header("Content-Type", "application/pdf");
      reply.header("Content-Disposition", contentDisposition(pdf.filename, "inline"));
      return reply.send(pdf.content);
    } catch (err) {
      if (err instanceof RunPlanSubcontractResourceError) return reply.code(400).send(errorBody(err));
      throw err;
    }
  });

  // Dagplan — every resource's work one day, derived at read time. Read
  // like the körplan (MO_READ); no price data. 400
  // day-plan-date-out-of-range outside today … today + 41.
  app.get("/planning/day-plan", { config: { access: MO_READ } }, async (req, reply) => {
    const query = dayPlanQuerySchema.parse(req.query);
    try {
      return await service.getDayPlan(query);
    } catch (err) {
      if (err instanceof DayPlanDateOutOfRangeError) return reply.code(400).send(errorBody(err));
      throw err;
    }
  });

  // Dagplanens Utleveranser och Inleveranser: the kundorder rows to ship
  // and the inköpsorder rows to arrive the day (today with the passed ones).
  // Customers and suppliers are office data — the module's read rule, no
  // workshop exception; no prices. Same window and 400 as the dagplan.
  app.get("/planning/day-plan/orders", async (req, reply) => {
    const query = dayPlanOrdersQuerySchema.parse(req.query);
    try {
      return await service.getDayPlanOrders(query);
    } catch (err) {
      if (err instanceof DayPlanDateOutOfRangeError) return reply.code(400).send(errorBody(err));
      throw err;
    }
  });

  // The same day as a PDF (A4 landscape) — Skriv ut.
  app.get("/planning/day-plan/pdf", { config: { access: MO_READ } }, async (req, reply) => {
    const query = dayPlanQuerySchema.parse(req.query);
    try {
      const pdf = await service.getDayPlanPdf(query);
      reply.header("Content-Type", "application/pdf");
      reply.header("Content-Disposition", contentDisposition(pdf.filename, "inline"));
      return reply.send(pdf.content);
    } catch (err) {
      if (err instanceof DayPlanDateOutOfRangeError) return reply.code(400).send(errorBody(err));
      throw err;
    }
  });

  // Ordningen inom dagen (#18): the whole day's list on the resource in the
  // wanted order. Module default write = tillverkning (arbetsledaren — the
  // workshop profile reads the körplan but does not order it). No dates are
  // touched. 409 run-plan-order-changed when the day's operations are not
  // the ones sent: nothing written, the web reads the körplan again.
  app.put("/planning/run-plan/order", async (req, reply) => {
    const input = runPlanOrderSchema.parse(req.body);
    try {
      const result = await service.setRunPlanOrder(input, req.user!.id);
      if (!result) return reply.code(404).send(errorBody(new WorkCenterNotFoundError(input.workCenterId)));
      return result;
    } catch (err) {
      if (err instanceof RunPlanSubcontractResourceError) return reply.code(400).send(errorBody(err));
      if (err instanceof RunPlanOrderChangedError) return reply.code(409).send(errorBody(err));
      throw err;
    }
  });

  // Produktionsplanering — the three plan writes, each one transaction under
  // the production_plan lock. Module default: write = tillverkning.
  // Planera: every open TO replanned on free capacity, hand-moved days kept.
  app.post("/planning/plan", async (req) => service.planProductionRun(req.user!.id));

  // Flytta: start the operation on a chosen day (locked); the TO's later
  // unlocked operations follow when moveFollowing is set. The preview
  // answers what the same body would do and writes nothing — like Samkör's
  // it still needs the write rule and is NOT readOnlySafe (a read-only
  // account cannot move anyway). Both refuse alike; 409
  // operation-plan-changed when expectedStartDate is sent and the stored
  // start day is another one: nothing written, the web reads again.
  const moveRoute = <T>(run: (opId: string, input: MoveOperationInput, userId: string) => Promise<T>) =>
    async (req: FastifyRequest<{ Params: { opId: string } }>, reply: FastifyReply) => {
      const input = moveOperationSchema.parse(req.body);
      try {
        return await run(req.params.opId, input, req.user!.id);
      } catch (err) {
        if (err instanceof OperationNotFoundError) return reply.code(404).send(errorBody(err));
        if (err instanceof PlanDateInPastError) return reply.code(400).send(errorBody(err));
        if (err instanceof OperationPlanChangedError) return reply.code(409).send(errorBody(err));
        if (err instanceof PlanDateNoCapacityError) return reply.code(409).send(errorBody(err));
        if (err instanceof OperationNotPlannableError) return reply.code(409).send(errorBody(err));
        throw err;
      }
    };
  app.post<{ Params: { opId: string } }>(
    "/planning/operations/:opId/move",
    moveRoute((opId, input, userId) => service.moveOperation(opId, input, userId))
  );
  app.post<{ Params: { opId: string } }>(
    "/planning/operations/:opId/move/preview",
    moveRoute((opId, input) => service.previewMoveOperation(opId, input))
  );

  // Samkör: the chosen operations of one resource moved to one day with
  // Flytta's rule, laid next to each other and locked. The preview computes
  // the same answer and writes nothing — it still needs the write rule and
  // is NOT readOnlySafe (a read-only account cannot co-run anyway). 409
  // co-run-changed when a selected operation is not where the list showed
  // it: nothing written, the web reads the list again.
  const coRunRoute = (run: (input: CoRunInput, userId: string) => ReturnType<PlanningService["coRun"]>) =>
    async (req: FastifyRequest, reply: FastifyReply) => {
      const input = coRunSchema.parse(req.body);
      try {
        const result = await run(input, req.user!.id);
        if (!result) return reply.code(404).send(errorBody(new WorkCenterNotFoundError(input.workCenterId)));
        return result;
      } catch (err) {
        if (err instanceof OperationNotFoundError) return reply.code(404).send(errorBody(err));
        if (err instanceof RunPlanSubcontractResourceError) return reply.code(400).send(errorBody(err));
        if (err instanceof PlanDateInPastError) return reply.code(400).send(errorBody(err));
        if (err instanceof CoRunChangedError) return reply.code(409).send(errorBody(err));
        if (err instanceof PlanDateNoCapacityError) return reply.code(409).send(errorBody(err));
        if (err instanceof OperationNotPlannableError) return reply.code(409).send(errorBody(err));
        throw err;
      }
    };
  app.post("/planning/co-run/preview", coRunRoute((input) => service.previewCoRun(input)));
  app.post("/planning/co-run", coRunRoute((input, userId) => service.coRun(input, userId)));

  // Lås upp: the days stay until the next Planera. Idempotent.
  app.post<{ Params: { opId: string } }>("/planning/operations/:opId/unlock", async (req, reply) => {
    try {
      return await service.unlockOperation(req.params.opId, req.user!.id);
    } catch (err) {
      if (err instanceof OperationNotFoundError) return reply.code(404).send(errorBody(err));
      throw err;
    }
  });

  // Strukturvyn (etapp 4): one order's whole tree with the planned days,
  // opened on a TO or a kundorder (exactly one of the two, else 400). Read
  // like a TO (MO_READ — the TO card already shows the kundorder number and
  // the customer to the same profiles); a GET, so a read-only account may
  // read it. No prices in the answer.
  app.get("/planning/structure", { config: { access: MO_READ } }, async (req, reply) => {
    const query = structureQuerySchema.parse(req.query);
    try {
      return await service.getStructure(query);
    } catch (err) {
      if (err instanceof ManufacturingOrderNotFoundError || err instanceof SalesOrderNotFoundError) return reply.code(404).send(errorBody(err));
      throw err;
    }
  });

  // Lås upp hela ordern / Lås upp strukturen (S27): the locks of the given
  // TOs' operations removed; the days stay until the next Planera.
  // Idempotent. Module default write = tillverkning; 404 for a TO that does
  // not exist (nothing written).
  app.post("/planning/unlock-orders", async (req, reply) => {
    const input = unlockOrdersSchema.parse(req.body);
    try {
      return await service.unlockOrders(input, req.user!.id);
    } catch (err) {
      if (err instanceof ManufacturingOrderNotFoundError) return reply.code(404).send(errorBody(err));
      throw err;
    }
  });

  // Planera om strukturen (etapp 5): the TO and the chosen halvfabrikat-TOs
  // under it planned again, children before parents, and locked. The preview
  // computes the same answer and writes nothing — it still needs the write
  // rule and is NOT readOnlySafe (as Samkör's and Flytta's). Module default
  // write = tillverkning. 409 replan-structure-changed carries the fresh
  // preview in `result` (the tree or its dates are not the ones confirmed,
  // or a chosen TO may not be chosen); 409 replan-structure-not-plannable
  // when a chosen TO does not fit within the horizon; 409
  // invalid-status-transition for a TO that is no longer open; 404 for a TO
  // that does not exist. Nothing is written in any of them.
  const replanErrors = (err: unknown, reply: FastifyReply) => {
    if (err instanceof ManufacturingOrderNotFoundError) return reply.code(404).send(errorBody(err));
    if (err instanceof ReplanStructureChangedError) return reply.code(409).send({ ...errorBody(err), result: err.result });
    if (err instanceof ReplanStructureNotPlannableError) return reply.code(409).send({ ...errorBody(err), orderNumbers: err.orderNumbers });
    if (err instanceof InvalidStatusTransitionError) return reply.code(409).send({ ...errorBody(err), orderNumber: err.orderNumber });
    throw err;
  };
  app.post<{ Params: { id: string } }>("/manufacturing-orders/:id/replan-structure/preview", async (req, reply) => {
    const input = replanStructurePreviewSchema.parse(req.body);
    try {
      return await service.previewReplanStructure(req.params.id, input);
    } catch (err) {
      return replanErrors(err, reply);
    }
  });
  app.post<{ Params: { id: string } }>("/manufacturing-orders/:id/replan-structure", async (req, reply) => {
    const input = replanStructureSchema.parse(req.body);
    try {
      return await service.replanStructure(req.params.id, input, req.user!.id);
    } catch (err) {
      return replanErrors(err, reply);
    }
  });

  // Order proposals -> real orders: one draft IO per primary supplier plus
  // one planned TO per manufactured article. Partial success is reported
  // per proposal in `errors`, created orders are kept.
  // Access: Inköp or Tillverkning for purchase and lego proposals (Behöver
  // beställas in Aviseringar sends them); a proposal that makes a TO
  // (manufacture, configured) needs Tillverkning — the whole call is refused
  // (403 forbidden, nothing created), so an Inköp user never creates a TO.
  app.post("/planning/orders", { config: { access: PLANNING_ORDERS } }, async (req, reply) => {
    const input = createPlanningOrdersSchema.parse(req.body);
    const makesOrders = input.proposals.some((p) => p.kind === "manufacture" || p.kind === "configured");
    if (makesOrders && !satisfiesRule(req.user!, MO_PROPOSAL_WRITE)) {
      return reply.code(403).send(errorBody(new ForbiddenError()));
    }
    const result = await service.createOrdersFromProposals(input, req.user!.id);
    return reply.code(201).send(result);
  });
}
