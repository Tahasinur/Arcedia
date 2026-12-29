CREATE INDEX IF NOT EXISTS "dispute_messages_dispute_idx" ON "dispute_messages" USING btree ("dispute_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "trades_unsettled_announced_idx" ON "trades" USING btree ("state", "announced_at") WHERE "settled_at" IS NULL AND "state" IN ('completed', 'refunded');--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "trades_awaiting_payment_updated_idx" ON "trades" USING btree ("updated_at") WHERE "state" = 'awaiting_payment';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "outbox_unpublished_idx" ON "outbox" USING btree ("id") WHERE "published_at" IS NULL;
