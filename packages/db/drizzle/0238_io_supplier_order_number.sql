-- Leverantörens ordernummer (2026-11-30, the user: "Jag vill kunna lägga till
-- Leverantörens ordernummer på inköpsorder"): the supplier's own number for
-- the purchase order, from its order confirmation. Optional, no backfill.
ALTER TABLE "purchase_orders" ADD COLUMN "supplier_order_number" varchar(50);
