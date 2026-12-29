ALTER TABLE "cart_items"
  ADD COLUMN IF NOT EXISTS "brief" text,
  ADD COLUMN IF NOT EXISTS "reference_urls" jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE "order_lines"
  ADD COLUMN IF NOT EXISTS "brief" text,
  ADD COLUMN IF NOT EXISTS "reference_urls" jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "license" varchar(20) NOT NULL DEFAULT 'personal',
  ADD COLUMN IF NOT EXISTS "asset_version" varchar(32),
  ADD COLUMN IF NOT EXISTS "require_acceptance" boolean NOT NULL DEFAULT false;
