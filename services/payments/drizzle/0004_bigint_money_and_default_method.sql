ALTER TABLE "payments"
  ALTER COLUMN "amount" TYPE bigint,
  ALTER COLUMN "refunded" TYPE bigint;--> statement-breakpoint
ALTER TABLE "transfers"
  ALTER COLUMN "gross" TYPE bigint,
  ALTER COLUMN "commission" TYPE bigint,
  ALTER COLUMN "amount" TYPE bigint,
  ALTER COLUMN "refunded" TYPE bigint,
  ALTER COLUMN "refund_due" TYPE bigint;--> statement-breakpoint
ALTER TABLE "refunds"
  ALTER COLUMN "amount" TYPE bigint;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "payment_methods_user_default_key" ON "payment_methods" USING btree ("user_id", "provider") WHERE "is_default" = true;
