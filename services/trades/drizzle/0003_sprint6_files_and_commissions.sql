ALTER TABLE "trades" DROP CONSTRAINT IF EXISTS "trades_state_known";
ALTER TABLE "trades" ADD CONSTRAINT "trades_state_known"
  CHECK ("state" IN ('awaiting_payment','pending_acceptance','in_progress','reviewing','disputed','completed','refunded','cancelled'));

ALTER TABLE "trade_events" ALTER COLUMN "reason" TYPE varchar(28);

ALTER TABLE "trades"
  ADD COLUMN IF NOT EXISTS "accept_by" timestamptz,
  ADD COLUMN IF NOT EXISTS "require_acceptance" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "extension_days" integer,
  ADD COLUMN IF NOT EXISTS "extension_reason" text,
  ADD COLUMN IF NOT EXISTS "extension_requested_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "cancel_requested_by" varchar(10),
  ADD COLUMN IF NOT EXISTS "cancel_reason" text,
  ADD COLUMN IF NOT EXISTS "milestones" jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "tip_amount" bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "reference_urls" jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "license" varchar(20) NOT NULL DEFAULT 'personal',
  ADD COLUMN IF NOT EXISTS "asset_version" varchar(32);

CREATE INDEX IF NOT EXISTS "trades_accept_by" ON "trades" ("accept_by") WHERE "state" = 'pending_acceptance';

CREATE TABLE IF NOT EXISTS "deliveries" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "trade_id" uuid NOT NULL REFERENCES "trades"("id") ON DELETE CASCADE,
  "version" integer NOT NULL,
  "message" text NOT NULL,
  "created_by" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "deliveries_trade_idx" ON "deliveries" ("trade_id", "version");

CREATE TABLE IF NOT EXISTS "trade_files" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "trade_id" uuid NOT NULL REFERENCES "trades"("id") ON DELETE CASCADE,
  "delivery_id" uuid REFERENCES "deliveries"("id") ON DELETE SET NULL,
  "kind" varchar(16) NOT NULL CHECK ("kind" IN ('preview','final','reference')),
  "filename" varchar(255) NOT NULL,
  "content_type" varchar(120) NOT NULL,
  "size_bytes" bigint NOT NULL,
  "sha256" varchar(64) NOT NULL,
  "storage_key" text NOT NULL,
  "scan_status" varchar(16) NOT NULL DEFAULT 'clean',
  "watermarked" boolean NOT NULL DEFAULT false,
  "uploaded_by" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "trade_files_trade_idx" ON "trade_files" ("trade_id", "created_at");

CREATE TABLE IF NOT EXISTS "download_log" (
  "id" bigserial PRIMARY KEY,
  "trade_id" uuid NOT NULL REFERENCES "trades"("id") ON DELETE CASCADE,
  "file_id" uuid NOT NULL REFERENCES "trade_files"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL,
  "ip" varchar(64),
  "user_agent" text,
  "downloaded_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "download_log_trade_idx" ON "download_log" ("trade_id", "downloaded_at");
CREATE INDEX IF NOT EXISTS "download_log_file_idx" ON "download_log" ("file_id");
