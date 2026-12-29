ALTER TABLE "trades"
  ALTER COLUMN "amount" TYPE bigint,
  ALTER COLUMN "refund_amount" TYPE bigint;--> statement-breakpoint
ALTER TABLE "disputes"
  ALTER COLUMN "requested_amount" TYPE bigint,
  ALTER COLUMN "max_amount" TYPE bigint,
  ALTER COLUMN "refund_amount" TYPE bigint;
