-- Önskat leveransdatum på offert och kundorder (leveranstid mot kundens datum,
-- etapp 3, 2026-12-12): the date the customer asked for, beside Leveransdatum
-- (expected_delivery_date, the date promised). On the order and per row (null
-- = the order's). Existing orders get none — their Leveransdatum stays the
-- only date, and the check answers against it as before.
ALTER TABLE "sales_order_rows" ADD COLUMN "requested_delivery_date" date;--> statement-breakpoint
ALTER TABLE "sales_orders" ADD COLUMN "requested_delivery_date" date;
