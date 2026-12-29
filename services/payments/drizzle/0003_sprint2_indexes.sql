CREATE INDEX IF NOT EXISTS "transfers_order_idx" ON "transfers" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "transfers_status_claimed_idx" ON "transfers" USING btree ("status", "claimed_at") WHERE "status" IN ('releasing', 'refunding');--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "transfers_held_payout_due_idx" ON "transfers" USING btree ("id") WHERE "status" = 'held' AND "payout_due" = true;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "refunds_payment_idx" ON "refunds" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "refunds_pending_claimed_idx" ON "refunds" USING btree ("status", "claimed_at") WHERE "status" = 'pending';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "connected_accounts_provider_idx" ON "connected_accounts" USING btree ("provider_account_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "outbox_unpublished_idx" ON "outbox" USING btree ("id") WHERE "published_at" IS NULL;
