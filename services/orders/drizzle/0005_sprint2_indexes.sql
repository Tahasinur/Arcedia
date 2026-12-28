CREATE INDEX IF NOT EXISTS "order_lines_order_idx" ON "order_lines" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "order_lines_seller_order_idx" ON "order_lines" USING btree ("seller_order_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "status_history_order_idx" ON "status_history" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "outbox_unpublished_idx" ON "outbox" USING btree ("id") WHERE "published_at" IS NULL;
