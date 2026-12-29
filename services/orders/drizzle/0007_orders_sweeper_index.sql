CREATE INDEX IF NOT EXISTS "orders_pending_payment_deadline_idx"
  ON "orders" USING btree ("payment_deadline")
  WHERE "status" = 'pending_payment';
