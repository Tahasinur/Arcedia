ALTER TABLE "order_lines" ADD COLUMN "listing_type" varchar(12) DEFAULT 'asset' NOT NULL;--> statement-breakpoint
ALTER TABLE "order_lines" ADD COLUMN "delivery_days" integer;--> statement-breakpoint
ALTER TABLE "order_lines" ADD COLUMN "revisions" integer;--> statement-breakpoint
ALTER TABLE "seller_orders" ADD COLUMN "trade_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- The old delivery steps become the matching trade states.
UPDATE "seller_orders" SET "status" = CASE "status" WHEN 'processing' THEN 'in_progress' WHEN 'shipped' THEN 'reviewing' WHEN 'delivered' THEN 'completed' ELSE "status" END;--> statement-breakpoint
UPDATE "status_history" SET "status" = CASE "status" WHEN 'processing' THEN 'in_progress' WHEN 'shipped' THEN 'reviewing' WHEN 'delivered' THEN 'completed' ELSE "status" END;