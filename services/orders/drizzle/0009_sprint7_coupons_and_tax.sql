CREATE TABLE IF NOT EXISTS "coupons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(32) NOT NULL,
	"store_id" uuid,
	"discount_type" varchar(12) NOT NULL,
	"discount_value" integer NOT NULL,
	"min_order_usd" integer DEFAULT 0 NOT NULL,
	"max_uses" integer,
	"used_count" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "coupons_code_key" ON "coupons" USING btree (upper("code"));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "coupons_store_idx" ON "coupons" USING btree ("store_id");
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "coupon_code" varchar(32);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "discount" bigint DEFAULT 0 NOT NULL;
