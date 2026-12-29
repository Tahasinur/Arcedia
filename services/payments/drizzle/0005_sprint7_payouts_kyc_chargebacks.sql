ALTER TABLE "payments" ALTER COLUMN "provider" TYPE varchar(20);
--> statement-breakpoint
ALTER TABLE "transfers" ADD COLUMN IF NOT EXISTS "frozen" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "connected_accounts" ADD COLUMN IF NOT EXISTS "payout_method" varchar(20) DEFAULT 'stripe' NOT NULL;
--> statement-breakpoint
ALTER TABLE "connected_accounts" ADD COLUMN IF NOT EXISTS "payout_destination" varchar(160);
--> statement-breakpoint
ALTER TABLE "connected_accounts" ADD COLUMN IF NOT EXISTS "country" varchar(2) DEFAULT 'US' NOT NULL;
--> statement-breakpoint
ALTER TABLE "connected_accounts" ADD COLUMN IF NOT EXISTS "tax_form_type" varchar(16);
--> statement-breakpoint
ALTER TABLE "connected_accounts" ADD COLUMN IF NOT EXISTS "tax_id_last4" varchar(8);
--> statement-breakpoint
ALTER TABLE "connected_accounts" ADD COLUMN IF NOT EXISTS "kyc_status" varchar(16) DEFAULT 'unverified' NOT NULL;
--> statement-breakpoint
ALTER TABLE "connected_accounts" ADD COLUMN IF NOT EXISTS "kyc_submitted_at" timestamp with time zone;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "chargebacks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_id" uuid NOT NULL,
	"provider_dispute_id" varchar(80) NOT NULL,
	"amount" bigint NOT NULL,
	"currency" varchar(3) NOT NULL,
	"reason" varchar(80) NOT NULL,
	"status" varchar(16) DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "chargebacks" ADD CONSTRAINT "chargebacks_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "chargebacks_provider_dispute_key" ON "chargebacks" USING btree ("provider_dispute_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "chargebacks_payment_idx" ON "chargebacks" USING btree ("payment_id");
