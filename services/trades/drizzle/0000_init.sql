CREATE TABLE "dispute_messages" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"dispute_id" uuid NOT NULL,
	"author_id" uuid,
	"author_role" varchar(10) NOT NULL,
	"text" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "disputes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trade_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"seller_order_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"buyer_id" uuid NOT NULL,
	"reason" varchar(20) NOT NULL,
	"description" text NOT NULL,
	"requested_amount" integer NOT NULL,
	"max_amount" integer NOT NULL,
	"currency" varchar(3) NOT NULL,
	"status" varchar(20) DEFAULT 'open' NOT NULL,
	"resolution" varchar(20),
	"refund_amount" integer,
	"seller_deadline" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "outbox" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"event_id" uuid NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	CONSTRAINT "outbox_event_id_unique" UNIQUE("event_id")
);
--> statement-breakpoint
CREATE TABLE "trade_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"trade_id" uuid NOT NULL,
	"from_state" varchar(20),
	"to_state" varchar(20) NOT NULL,
	"actor" varchar(10) NOT NULL,
	"reason" varchar(20) NOT NULL,
	"note" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trades" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" varchar(20) NOT NULL,
	"order_id" uuid NOT NULL,
	"order_number" integer NOT NULL,
	"seller_order_id" uuid NOT NULL,
	"product_id" varchar(64) NOT NULL,
	"title" varchar(160) NOT NULL,
	"image" text,
	"quantity" integer NOT NULL,
	"type" varchar(12) NOT NULL,
	"buyer_id" uuid NOT NULL,
	"buyer_name" varchar(120) NOT NULL,
	"store_id" uuid NOT NULL,
	"store_name" varchar(80) NOT NULL,
	"amount" integer NOT NULL,
	"currency" varchar(3) NOT NULL,
	"state" varchar(20) DEFAULT 'awaiting_payment' NOT NULL,
	"brief" text,
	"delivery_days" integer,
	"revisions_left" integer DEFAULT 0 NOT NULL,
	"deliver_by" timestamp with time zone,
	"review_until" timestamp with time zone,
	"refund_amount" integer DEFAULT 0 NOT NULL,
	"announced_at" timestamp with time zone,
	"settled_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trades_state_known" CHECK ("trades"."state" IN ('awaiting_payment','in_progress','reviewing','disputed','completed','refunded','cancelled')),
	CONSTRAINT "trades_refund_within_amount" CHECK ("trades"."refund_amount" BETWEEN 0 AND "trades"."amount"),
	CONSTRAINT "trades_revisions_not_negative" CHECK ("trades"."revisions_left" >= 0)
);
--> statement-breakpoint
ALTER TABLE "dispute_messages" ADD CONSTRAINT "dispute_messages_dispute_id_disputes_id_fk" FOREIGN KEY ("dispute_id") REFERENCES "public"."disputes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_trade_id_trades_id_fk" FOREIGN KEY ("trade_id") REFERENCES "public"."trades"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_events" ADD CONSTRAINT "trade_events_trade_id_trades_id_fk" FOREIGN KEY ("trade_id") REFERENCES "public"."trades"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "disputes_trade_key" ON "disputes" USING btree ("trade_id");--> statement-breakpoint
CREATE INDEX "disputes_buyer" ON "disputes" USING btree ("buyer_id");--> statement-breakpoint
CREATE INDEX "disputes_store" ON "disputes" USING btree ("store_id");--> statement-breakpoint
CREATE INDEX "disputes_status" ON "disputes" USING btree ("status");--> statement-breakpoint
CREATE INDEX "trade_events_trade" ON "trade_events" USING btree ("trade_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "trades_seller_order_key" ON "trades" USING btree ("seller_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "trades_reference_key" ON "trades" USING btree ("reference");--> statement-breakpoint
CREATE INDEX "trades_order" ON "trades" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "trades_buyer" ON "trades" USING btree ("buyer_id","updated_at");--> statement-breakpoint
CREATE INDEX "trades_store" ON "trades" USING btree ("store_id","updated_at");--> statement-breakpoint
CREATE INDEX "trades_deliver_by" ON "trades" USING btree ("deliver_by");--> statement-breakpoint
CREATE INDEX "trades_review_until" ON "trades" USING btree ("review_until");--> statement-breakpoint
-- The timeline is evidence in a dispute, so the database refuses to change or delete it.
CREATE FUNCTION trade_events_are_final() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'trade_events rows cannot be changed or deleted';
END;
$$;--> statement-breakpoint
CREATE TRIGGER trade_events_are_final BEFORE UPDATE OR DELETE ON "trade_events"
FOR EACH ROW EXECUTE FUNCTION trade_events_are_final();