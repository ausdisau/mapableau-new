-- Growth Engine v0.1
-- Brand-scoped marketing intelligence. No participant / care FKs.
-- Forward-only; flags remain default-off. Do not apply in production without approval.

DO $$ BEGIN
  CREATE TYPE "GrowthContentState" AS ENUM (
    'draft',
    'reviewed',
    'approved',
    'queued',
    'provider_confirmed_scheduled',
    'verified_published',
    'held',
    'failed',
    'cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "GrowthDataProvenance" AS ENUM (
    'missing',
    'stale',
    'unsupported',
    'partial',
    'verified_live',
    'synthetic'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "GrowthRunKind" AS ENUM (
    'daily_ingest',
    'weekly_brief',
    'reconcile',
    'seo_audit',
    'manual'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "GrowthRunStatus" AS ENUM (
    'pending',
    'running',
    'succeeded',
    'failed',
    'skipped'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "growth_brands" (
  "id" TEXT PRIMARY KEY,
  "external_brand_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "timezone" TEXT NOT NULL DEFAULT 'Australia/Sydney',
  "connected" BOOLEAN NOT NULL DEFAULT false,
  "allowlisted" BOOLEAN NOT NULL DEFAULT true,
  "provider_id" TEXT NOT NULL DEFAULT 'synthetic',
  "metadata" JSONB,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "growth_brands_external_brand_id_key"
  ON "growth_brands" ("external_brand_id");
CREATE INDEX IF NOT EXISTS "growth_brands_provider_id_idx"
  ON "growth_brands" ("provider_id");

CREATE TABLE IF NOT EXISTS "growth_channels" (
  "id" TEXT PRIMARY KEY,
  "brand_id" TEXT NOT NULL,
  "external_channel_id" TEXT NOT NULL,
  "network" TEXT NOT NULL,
  "display_name" TEXT NOT NULL,
  "connected" BOOLEAN NOT NULL DEFAULT false,
  "provenance" "GrowthDataProvenance" NOT NULL DEFAULT 'synthetic',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "growth_channels_brand_id_fkey"
    FOREIGN KEY ("brand_id") REFERENCES "growth_brands"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "growth_channels_brand_id_external_channel_id_key"
  ON "growth_channels" ("brand_id", "external_channel_id");
CREATE INDEX IF NOT EXISTS "growth_channels_network_idx"
  ON "growth_channels" ("network");

CREATE TABLE IF NOT EXISTS "growth_metric_definitions" (
  "id" TEXT PRIMARY KEY,
  "metric_key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "unit" TEXT,
  "supported" BOOLEAN NOT NULL DEFAULT true,
  "notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "growth_metric_definitions_metric_key_key"
  ON "growth_metric_definitions" ("metric_key");

CREATE TABLE IF NOT EXISTS "growth_metric_snapshots" (
  "id" TEXT PRIMARY KEY,
  "brand_id" TEXT NOT NULL,
  "channel_id" TEXT,
  "metric_id" TEXT NOT NULL,
  "value" DOUBLE PRECISION,
  "window_start_utc" TIMESTAMPTZ(6) NOT NULL,
  "window_end_utc" TIMESTAMPTZ(6) NOT NULL,
  "provenance" "GrowthDataProvenance" NOT NULL DEFAULT 'synthetic',
  "as_of_utc" TIMESTAMPTZ(6) NOT NULL,
  "reason" TEXT,
  "run_id" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "growth_metric_snapshots_brand_id_fkey"
    FOREIGN KEY ("brand_id") REFERENCES "growth_brands"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "growth_metric_snapshots_channel_id_fkey"
    FOREIGN KEY ("channel_id") REFERENCES "growth_channels"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "growth_metric_snapshots_metric_id_fkey"
    FOREIGN KEY ("metric_id") REFERENCES "growth_metric_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "growth_metric_snapshots_brand_channel_metric_window_key"
  ON "growth_metric_snapshots" ("brand_id", "channel_id", "metric_id", "window_start_utc", "window_end_utc");
CREATE INDEX IF NOT EXISTS "growth_metric_snapshots_as_of_utc_idx"
  ON "growth_metric_snapshots" ("as_of_utc");
CREATE INDEX IF NOT EXISTS "growth_metric_snapshots_run_id_idx"
  ON "growth_metric_snapshots" ("run_id");

CREATE TABLE IF NOT EXISTS "growth_campaign_hypotheses" (
  "id" TEXT PRIMARY KEY,
  "brand_id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "statement" TEXT NOT NULL,
  "evidence_json" JSONB NOT NULL,
  "competing_explanations" JSONB,
  "sample_size" INTEGER,
  "status" TEXT NOT NULL DEFAULT 'proposed',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "growth_campaign_hypotheses_brand_id_fkey"
    FOREIGN KEY ("brand_id") REFERENCES "growth_brands"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "growth_campaign_hypotheses_brand_id_status_idx"
  ON "growth_campaign_hypotheses" ("brand_id", "status");

CREATE TABLE IF NOT EXISTS "growth_content_drafts" (
  "id" TEXT PRIMARY KEY,
  "brand_id" TEXT NOT NULL,
  "hypothesis_id" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "state" "GrowthContentState" NOT NULL DEFAULT 'draft',
  "text" TEXT NOT NULL,
  "media_urls" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "alt_texts" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "networks" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "scheduled_at_utc" TIMESTAMPTZ(6),
  "timezone" TEXT NOT NULL DEFAULT 'Australia/Sydney',
  "content_hash" TEXT NOT NULL,
  "created_by_user_id" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "growth_content_drafts_brand_id_fkey"
    FOREIGN KEY ("brand_id") REFERENCES "growth_brands"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "growth_content_drafts_hypothesis_id_fkey"
    FOREIGN KEY ("hypothesis_id") REFERENCES "growth_campaign_hypotheses"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "growth_content_drafts_brand_id_state_idx"
  ON "growth_content_drafts" ("brand_id", "state");
CREATE INDEX IF NOT EXISTS "growth_content_drafts_content_hash_idx"
  ON "growth_content_drafts" ("content_hash");

CREATE TABLE IF NOT EXISTS "growth_experiments" (
  "id" TEXT PRIMARY KEY,
  "brand_id" TEXT NOT NULL,
  "hypothesis_id" TEXT,
  "name" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'planned',
  "evidence_json" JSONB NOT NULL DEFAULT '{}',
  "outcome_notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "growth_experiments_brand_id_fkey"
    FOREIGN KEY ("brand_id") REFERENCES "growth_brands"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "growth_experiments_hypothesis_id_fkey"
    FOREIGN KEY ("hypothesis_id") REFERENCES "growth_campaign_hypotheses"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "growth_experiments_brand_id_status_idx"
  ON "growth_experiments" ("brand_id", "status");

CREATE TABLE IF NOT EXISTS "growth_approvals" (
  "id" TEXT PRIMARY KEY,
  "draft_id" TEXT NOT NULL,
  "content_hash" TEXT NOT NULL,
  "brand_external_id" TEXT NOT NULL,
  "networks" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "media_urls" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "scheduled_at_utc" TIMESTAMPTZ(6),
  "approved_by_user_id" TEXT NOT NULL,
  "revoked_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "growth_approvals_draft_id_fkey"
    FOREIGN KEY ("draft_id") REFERENCES "growth_content_drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "growth_approvals_draft_id_idx"
  ON "growth_approvals" ("draft_id");
CREATE INDEX IF NOT EXISTS "growth_approvals_content_hash_idx"
  ON "growth_approvals" ("content_hash");

CREATE TABLE IF NOT EXISTS "growth_external_post_identities" (
  "id" TEXT PRIMARY KEY,
  "brand_id" TEXT NOT NULL,
  "draft_id" TEXT,
  "external_post_id" TEXT NOT NULL,
  "provider_id" TEXT NOT NULL,
  "remote_status" TEXT,
  "approval_hash" TEXT,
  "last_reconciled_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "growth_external_post_identities_brand_id_fkey"
    FOREIGN KEY ("brand_id") REFERENCES "growth_brands"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "growth_external_post_identities_draft_id_fkey"
    FOREIGN KEY ("draft_id") REFERENCES "growth_content_drafts"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "growth_external_post_identities_provider_id_external_post_id_key"
  ON "growth_external_post_identities" ("provider_id", "external_post_id");
CREATE INDEX IF NOT EXISTS "growth_external_post_identities_brand_id_idx"
  ON "growth_external_post_identities" ("brand_id");

CREATE TABLE IF NOT EXISTS "growth_runs" (
  "id" TEXT PRIMARY KEY,
  "kind" "GrowthRunKind" NOT NULL,
  "status" "GrowthRunStatus" NOT NULL DEFAULT 'pending',
  "window_key" TEXT NOT NULL,
  "provider_id" TEXT NOT NULL,
  "dry_run" BOOLEAN NOT NULL DEFAULT true,
  "started_at" TIMESTAMPTZ(6),
  "finished_at" TIMESTAMPTZ(6),
  "summary_json" JSONB,
  "error_message" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "growth_runs_kind_window_key_key"
  ON "growth_runs" ("kind", "window_key");
CREATE INDEX IF NOT EXISTS "growth_runs_status_created_at_idx"
  ON "growth_runs" ("status", "created_at");

CREATE TABLE IF NOT EXISTS "growth_audit_events" (
  "id" TEXT PRIMARY KEY,
  "action" TEXT NOT NULL,
  "actor_user_id" TEXT,
  "brand_id" TEXT,
  "draft_id" TEXT,
  "detail_json" JSONB,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "growth_audit_events_action_created_at_idx"
  ON "growth_audit_events" ("action", "created_at");
CREATE INDEX IF NOT EXISTS "growth_audit_events_brand_id_idx"
  ON "growth_audit_events" ("brand_id");

CREATE TABLE IF NOT EXISTS "growth_learning_precedents" (
  "id" TEXT PRIMARY KEY,
  "brand_id" TEXT,
  "title" TEXT NOT NULL,
  "lesson" TEXT NOT NULL,
  "evidence_json" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "growth_learning_precedents_brand_id_idx"
  ON "growth_learning_precedents" ("brand_id");
