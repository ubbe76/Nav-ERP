import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  applyOrderConfirmationSchema,
  INVOICE_SCAN_MAX_FILE_BYTES,
  INVOICE_SCAN_MAX_FILES_PER_UPLOAD,
  interpretOrderConfirmationSchema,
  listOrderConfirmationsQuerySchema,
  rejectOrderConfirmationSchema,
  satisfiesRule,
  uploadOrderConfirmationQuerySchema,
} from "@navet/shared";
import { ForbiddenError } from "../../auth/middleware/permission.middleware.js";
import { z } from "zod";
import { errorBody } from "../../system/service/error-body.js";
import { contentDisposition } from "../../system/service/content-disposition.js";
import {
  OrderConfirmationAiNotConfiguredError,
  OrderConfirmationBusyError,
  OrderConfirmationDuplicateError,
  OrderConfirmationNotFoundError,
  OrderConfirmationOrderClosedError,
  OrderConfirmationStandardCostError,
  OrderConfirmationStandardCostNotAllowedError,
  OrderConfirmationSupplierPriceError,
  type OrderConfirmationService,
} from "../service/order-confirmation.service.js";
import type { UploadedFile } from "../service/invoice-scan.service.js";
import { InvalidStatusTransitionError, OverReceiptError, PurchaseOrderNotFoundError, PurchaseOrderRowNotFoundError } from "../service/purchase.service.js";

// Ordererkännanden — the routes (spec 2026-11-30-ordererkannanden).
// Registered with registerModule(..., { read: office, write: ["inkop"] }) like
// the invoice inbox. Every path parameter is :id (uuid).

function confirmationError(err: unknown, reply: FastifyReply) {
  if (err instanceof OrderConfirmationNotFoundError || err instanceof PurchaseOrderNotFoundError || err instanceof PurchaseOrderRowNotFoundError) {
    return reply.code(404).send(errorBody(err));
  }
  if (err instanceof OrderConfirmationDuplicateError) return reply.code(409).send({ ...errorBody(err), existing: err.existing });
  if (err instanceof OrderConfirmationSupplierPriceError || err instanceof OrderConfirmationStandardCostError) {
    return reply.code(409).send({ ...errorBody(err), reason: err.reason, rowId: err.rowId });
  }
  if (err instanceof OrderConfirmationStandardCostNotAllowedError) return reply.code(403).send(errorBody(new ForbiddenError()));
  if (
    err instanceof OrderConfirmationOrderClosedError ||
    err instanceof OrderConfirmationAiNotConfiguredError ||
    err instanceof OrderConfirmationBusyError ||
    err instanceof InvalidStatusTransitionError ||
    err instanceof OverReceiptError
  ) {
    return reply.code(409).send(errorBody(err));
  }
  throw err;
}

// Every file in the multipart body (any field name), at most
// INVOICE_SCAN_MAX_FILES_PER_UPLOAD; a file over the size limit is truncated
// and reported, never fatal (as the invoice inbox).
async function readFiles(req: FastifyRequest): Promise<UploadedFile[] | "too_many"> {
  const files: UploadedFile[] = [];
  const options = { limits: { fileSize: INVOICE_SCAN_MAX_FILE_BYTES }, throwFileSizeLimit: false } as Parameters<FastifyRequest["parts"]>[0];
  for await (const part of req.parts(options)) {
    if (part.type !== "file") continue;
    const data = await part.toBuffer();
    if (files.length >= INVOICE_SCAN_MAX_FILES_PER_UPLOAD) return "too_many";
    files.push({ filename: part.filename, contentType: part.mimetype, data, truncated: part.file.truncated });
  }
  return files;
}

const detailQuerySchema = z.object({ purchaseOrderId: z.string().uuid().optional() }).strict();

export async function orderConfirmationRoutes(app: FastifyInstance, opts: { service: OrderConfirmationService }) {
  const { service } = opts;

  async function run<T>(reply: FastifyReply, fn: () => Promise<T>) {
    try {
      return await fn();
    } catch (err) {
      return confirmationError(err, reply);
    }
  }

  app.get("/order-confirmations", async (req) => service.list(listOrderConfirmationsQuerySchema.parse(req.query)));

  // The inbox (several files) or the purchase order card (?purchaseOrderId=,
  // the order the file belongs to). { created, duplicates, rejected } — 201
  // when something was created, else 200.
  app.post("/order-confirmations", async (req, reply) => {
    const query = uploadOrderConfirmationQuerySchema.parse(req.query ?? {});
    if (!req.isMultipart()) return reply.code(400).send({ error: "Ingen fil skickades" });
    const files = await readFiles(req);
    if (files === "too_many") return reply.code(400).send({ error: `Högst ${INVOICE_SCAN_MAX_FILES_PER_UPLOAD} filer per uppladdning` });
    if (files.length === 0) return reply.code(400).send({ error: "Ingen fil skickades" });
    let result: Awaited<ReturnType<OrderConfirmationService["upload"]>>;
    try {
      result = await service.upload(files, query, req.user!.id);
    } catch (err) {
      return confirmationError(err, reply);
    }
    await reply.code(result.created.length > 0 ? 201 : 200).send(result);
    // Automatic AI (läge Automatiskt) on the created confirmations starts
    // AFTER the answer, outside any transaction.
    if (result.created.length > 0) void service.automaticAi(result.created.map((c) => c.id));
    return reply;
  });

  // ?purchaseOrderId= shows another of the supplier's orders on the review
  // page before it is applied (the picker).
  app.get<{ Params: { id: string } }>("/order-confirmations/:id", async (req, reply) => {
    const query = detailQuerySchema.parse(req.query ?? {});
    return run(reply, () => service.get(req.params.id, query));
  });

  app.get<{ Params: { id: string } }>("/order-confirmations/:id/file", async (req, reply) => {
    try {
      const file = await service.readFile(req.params.id);
      reply.header("Content-Type", file.contentType);
      // The type is the one the upload checked against the file's signature.
      reply.header("X-Content-Type-Options", "nosniff");
      reply.header("Content-Disposition", contentDisposition(file.filename, "inline"));
      return reply.send(file.data);
    } catch (err) {
      return confirmationError(err, reply);
    }
  });

  app.post<{ Params: { id: string } }>("/order-confirmations/:id/interpret", async (req, reply) => {
    const input = interpretOrderConfirmationSchema.parse(req.body ?? {});
    return run(reply, () => service.interpret(req.params.id, input.engine));
  });

  // Bekräfta ordern: answers with the applied confirmation.
  app.post<{ Params: { id: string } }>("/order-confirmations/:id/apply", async (req, reply) => {
    const input = applyOrderConfirmationSchema.parse(req.body);
    // Uppdatera standardpris takes Artiklar, like the article card's price.
    const mayWriteStandardCost = satisfiesRule(req.user!, ["artiklar"]);
    return run(reply, () => service.apply(req.params.id, input, req.user!.id, { mayWriteStandardCost }));
  });

  app.post<{ Params: { id: string } }>("/order-confirmations/:id/reject", async (req, reply) => {
    const input = rejectOrderConfirmationSchema.parse(req.body);
    return run(reply, () => service.reject(req.params.id, input.reason, req.user!.id));
  });

  app.post<{ Params: { id: string } }>("/order-confirmations/:id/restore", async (req, reply) =>
    run(reply, () => service.restore(req.params.id, req.user!.id))
  );

  app.delete<{ Params: { id: string } }>("/order-confirmations/:id", async (req, reply) =>
    run(reply, async () => {
      await service.remove(req.params.id, req.user!.id);
      return reply.code(204).send();
    })
  );
}
