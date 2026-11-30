import { z } from "zod";
import { aiInvoiceFieldsSchema } from "../invoice-scan/ai-fields.js";

// Ordererkännanden — what an AI interpretation answers with (step 3 of the
// spec): the fields of OrderConfirmationResult WITHOUT any matching id — the
// supplier, the purchase order and the rows are matched locally — each with
// the model's own confidence. Pure. The service validates every answer
// against this schema whatever the interpreter.

const confidence = z.enum(["high", "low"]);
const text = z.object({ value: z.string().nullable(), confidence });

export const aiOrderConfirmationRowSchema = z.object({
  description: z.string(),
  supplierArticleNumber: z.string().nullable(),
  // Our article number when the supplier printed it (Ert art.nr).
  ourArticleNumber: z.string().nullable(),
  quantity: z.number().finite().nullable(),
  unitPrice: z.number().finite().nullable(),
  // YYYY-MM-DD (a week given as its Friday by the model; checked locally).
  deliveryDate: z.string().nullable(),
  confidence,
});

export const aiOrderConfirmationFieldsSchema = z.object({
  // The SELLER — never the buyer (the company itself); the same block as an
  // invoice's.
  supplier: aiInvoiceFieldsSchema.shape.supplier,
  // Our order number as printed (Er order, Ert ordernr, Your order …).
  purchaseOrderReference: text,
  // The supplier's own number for the order.
  supplierOrderNumber: text,
  confirmationDate: text,
  // The confirmed delivery date for the whole order.
  deliveryDate: text,
  rows: z.array(aiOrderConfirmationRowSchema),
});
export type AiOrderConfirmationFields = z.infer<typeof aiOrderConfirmationFieldsSchema>;
export type AiOrderConfirmationRow = z.infer<typeof aiOrderConfirmationRowSchema>;
