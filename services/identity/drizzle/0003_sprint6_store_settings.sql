ALTER TABLE "stores"
  ADD COLUMN IF NOT EXISTS "vacation_mode" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "pause_commissions" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "max_commission_slots" integer NOT NULL DEFAULT 4,
  ADD COLUMN IF NOT EXISTS "social_links" jsonb NOT NULL DEFAULT '{}'::jsonb;
