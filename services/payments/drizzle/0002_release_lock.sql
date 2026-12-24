ALTER TABLE "refunds" ADD COLUMN "status" varchar(10) DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "claimed_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "transfers" ADD COLUMN "refunded" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "transfers" ADD COLUMN "payout_due" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "transfers" ADD COLUMN "refund_due" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "transfers" ADD COLUMN "claimed_at" timestamp with time zone;--> statement-breakpoint
-- Rows from before this change: work out what was refunded, so every row adds up.
UPDATE "refunds" SET "status" = 'succeeded';--> statement-breakpoint
UPDATE "transfers" SET "amount" = 0, "commission" = 0, "refunded" = "gross" WHERE "status" = 'reversed';--> statement-breakpoint
UPDATE "transfers" SET "refunded" = "gross" - "commission" - "amount" WHERE "status" <> 'reversed';--> statement-breakpoint
UPDATE "transfers" SET "payout_due" = true WHERE "status" = 'released';--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_adds_up" CHECK ("transfers"."gross" = "transfers"."amount" + "transfers"."commission" + "transfers"."refunded");--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_not_negative" CHECK (LEAST("transfers"."amount", "transfers"."commission", "transfers"."refunded") >= 0);