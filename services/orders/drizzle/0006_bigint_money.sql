ALTER TABLE "orders"
  ALTER COLUMN "subtotal" TYPE bigint,
  ALTER COLUMN "tax_total" TYPE bigint,
  ALTER COLUMN "total" TYPE bigint;--> statement-breakpoint
ALTER TABLE "seller_orders"
  ALTER COLUMN "subtotal" TYPE bigint,
  ALTER COLUMN "tax" TYPE bigint,
  ALTER COLUMN "total" TYPE bigint,
  ALTER COLUMN "commission" TYPE bigint,
  ALTER COLUMN "refunded" TYPE bigint;--> statement-breakpoint
ALTER TABLE "order_lines"
  ALTER COLUMN "unit_price" TYPE bigint,
  ALTER COLUMN "total" TYPE bigint;
