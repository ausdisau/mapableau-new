-- AD Agent Runtime v0.1
-- Durable registry, jobs, leases, schedule requests, audit, budgets.
-- Flags remain default-off. Do not apply in production without approval.

DO $$ BEGIN
  CREATE TYPE "RuntimeAgentKind" AS ENUM ('growth_analytics', 'content', 'evolution_seo');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "RuntimeLifecycleState" AS ENUM ('dormant', 'activating', 'running', 'waiting', 'paused', 'failed', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "RuntimeJobStatus" AS ENUM ('pending', 'leased', 'running', 'succeeded', 'failed', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "RuntimeScheduleRequestStatus" AS ENUM ('pending', 'approved', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "runtime_agents" (
  "id" TEXT PRIMARY KEY,
  "key" TEXT NOT NULL UNIQUE,
  "kind" "RuntimeAgentKind" NOT NULL,
  "display_name" TEXT NOT NULL,
  "lifecycle" "RuntimeLifecycleState" NOT NULL DEFAULT 'dormant',
  "max_activations_per_day" INTEGER NOT NULL DEFAULT 24,
  "token_budget" INTEGER NOT NULL DEFAULT 20000,
  "limits_json" JSONB,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "runtime_objectives" (
  "id" TEXT PRIMARY KEY,
  "agent_id" TEXT NOT NULL REFERENCES "runtime_agents"("id") ON DELETE CASCADE,
  "title" TEXT NOT NULL,
  "statement" TEXT NOT NULL,
  "protected" BOOLEAN NOT NULL DEFAULT true,
  "approved" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "runtime_objectives_agent_id_idx" ON "runtime_objectives" ("agent_id");

CREATE TABLE IF NOT EXISTS "runtime_agent_memories" (
  "id" TEXT PRIMARY KEY,
  "agent_id" TEXT NOT NULL REFERENCES "runtime_agents"("id") ON DELETE CASCADE,
  "key" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "untrusted" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS "runtime_agent_memories_agent_id_key_key" ON "runtime_agent_memories" ("agent_id", "key");

CREATE TABLE IF NOT EXISTS "runtime_reflections" (
  "id" TEXT PRIMARY KEY,
  "agent_id" TEXT NOT NULL REFERENCES "runtime_agents"("id") ON DELETE CASCADE,
  "job_id" TEXT,
  "content" TEXT NOT NULL,
  "untrusted" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "runtime_reflections_agent_id_idx" ON "runtime_reflections" ("agent_id");

CREATE TABLE IF NOT EXISTS "runtime_jobs" (
  "id" TEXT PRIMARY KEY,
  "agent_id" TEXT REFERENCES "runtime_agents"("id") ON DELETE SET NULL,
  "agent_key" TEXT NOT NULL,
  "job_type" TEXT NOT NULL,
  "status" "RuntimeJobStatus" NOT NULL DEFAULT 'pending',
  "payload_json" JSONB NOT NULL DEFAULT '{}',
  "idempotency_key" TEXT NOT NULL UNIQUE,
  "not_before" TIMESTAMPTZ(6) NOT NULL,
  "parent_job_id" TEXT,
  "delegation_depth" INTEGER NOT NULL DEFAULT 0,
  "delegation_path" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "error_message" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "runtime_jobs_status_not_before_idx" ON "runtime_jobs" ("status", "not_before");
CREATE INDEX IF NOT EXISTS "runtime_jobs_agent_key_idx" ON "runtime_jobs" ("agent_key");

CREATE TABLE IF NOT EXISTS "runtime_leases" (
  "id" TEXT PRIMARY KEY,
  "job_id" TEXT NOT NULL UNIQUE REFERENCES "runtime_jobs"("id") ON DELETE CASCADE,
  "owner" TEXT NOT NULL,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "heartbeat_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "runtime_leases_expires_at_idx" ON "runtime_leases" ("expires_at");

CREATE TABLE IF NOT EXISTS "runtime_schedule_requests" (
  "id" TEXT PRIMARY KEY,
  "agent_key" TEXT NOT NULL,
  "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "run_at" TIMESTAMPTZ(6) NOT NULL,
  "reason" TEXT NOT NULL,
  "status" "RuntimeScheduleRequestStatus" NOT NULL DEFAULT 'pending',
  "approved_by_user_id" TEXT,
  "job_type" TEXT NOT NULL,
  "payload_json" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "runtime_schedule_requests_status_run_at_idx" ON "runtime_schedule_requests" ("status", "run_at");

CREATE TABLE IF NOT EXISTS "runtime_audit_events" (
  "id" TEXT PRIMARY KEY,
  "action" TEXT NOT NULL,
  "actor" TEXT NOT NULL,
  "agent_key" TEXT,
  "job_id" TEXT,
  "detail_json" JSONB,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "runtime_audit_events_action_created_at_idx" ON "runtime_audit_events" ("action", "created_at");

CREATE TABLE IF NOT EXISTS "runtime_budget_ledger" (
  "id" TEXT PRIMARY KEY,
  "agent_key" TEXT,
  "tokens" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "runtime_budget_ledger_agent_key_created_at_idx" ON "runtime_budget_ledger" ("agent_key", "created_at");

CREATE TABLE IF NOT EXISTS "runtime_outbox_events" (
  "id" TEXT PRIMARY KEY,
  "event_type" TEXT NOT NULL,
  "payload_json" JSONB NOT NULL,
  "published_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "runtime_outbox_events_published_at_created_at_idx" ON "runtime_outbox_events" ("published_at", "created_at");
