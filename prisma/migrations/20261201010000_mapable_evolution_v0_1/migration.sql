-- MapAble Evolution v0.1

CREATE TYPE "EvolutionEventSource" AS ENUM ('synthetic', 'live');
CREATE TYPE "EvolutionFindingStatus" AS ENUM ('open', 'investigating', 'verified', 'escalated', 'dismissed', 'patched_draft', 'resolved');
CREATE TYPE "EvolutionJobKind" AS ENUM ('aggregate', 'investigate', 'a11y_scan', 'repair', 'consolidate', 'reconcile');
CREATE TYPE "EvolutionJobStatus" AS ENUM ('pending', 'running', 'succeeded', 'failed', 'skipped', 'timed_out', 'budget_exhausted');
CREATE TYPE "EvolutionHypothesisStatus" AS ENUM ('proposed', 'competing', 'supported', 'rejected');
CREATE TYPE "EvolutionGovernanceDecision" AS ENUM ('allow_investigate', 'escalate', 'refuse', 'pause', 'resume');

CREATE TABLE "evolution_control_state" (
    "id" TEXT NOT NULL,
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "pause_reason" TEXT,
    "paused_by_user_id" TEXT,
    "paused_at" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "evolution_control_state_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "evolution_telemetry_events" (
    "id" TEXT NOT NULL,
    "source" "EvolutionEventSource" NOT NULL DEFAULT 'synthetic',
    "module" TEXT NOT NULL,
    "route_template" TEXT NOT NULL,
    "interaction_category" TEXT NOT NULL,
    "error_category" TEXT,
    "error_code" TEXT,
    "performance_ms" INTEGER,
    "workflow_outcome" TEXT,
    "a11y_feedback_code" TEXT,
    "app_version" TEXT NOT NULL,
    "deployment_id" TEXT NOT NULL,
    "organisation_id" TEXT,
    "tenant_key" TEXT NOT NULL DEFAULT 'default',
    "purpose" TEXT NOT NULL DEFAULT 'experience_analytics',
    "consent_present" BOOLEAN NOT NULL DEFAULT false,
    "payload_json" JSONB NOT NULL DEFAULT '{}',
    "retention_expires_at" TIMESTAMPTZ(6) NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evolution_telemetry_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "evolution_telemetry_events_module_occurred_at_idx" ON "evolution_telemetry_events"("module", "occurred_at");
CREATE INDEX "evolution_telemetry_events_tenant_key_organisation_id_idx" ON "evolution_telemetry_events"("tenant_key", "organisation_id");
CREATE INDEX "evolution_telemetry_events_retention_expires_at_idx" ON "evolution_telemetry_events"("retention_expires_at");
CREATE INDEX "evolution_telemetry_events_source_module_idx" ON "evolution_telemetry_events"("source", "module");

CREATE TABLE "evolution_aggregate_buckets" (
    "id" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "route_template" TEXT NOT NULL,
    "metric_key" TEXT NOT NULL,
    "bucket_start" TIMESTAMPTZ(6) NOT NULL,
    "bucket_end" TIMESTAMPTZ(6) NOT NULL,
    "count" INTEGER NOT NULL,
    "suppressed" BOOLEAN NOT NULL DEFAULT false,
    "k_threshold" INTEGER NOT NULL,
    "tenant_key" TEXT NOT NULL DEFAULT 'default',
    "organisation_scope" TEXT NOT NULL DEFAULT 'none',
    "organisation_id" TEXT,
    "deployment_id" TEXT,
    "payload_json" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evolution_aggregate_buckets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "evolution_agg_bucket_uidx" ON "evolution_aggregate_buckets"("module", "route_template", "metric_key", "bucket_start", "tenant_key", "organisation_scope");
CREATE INDEX "evolution_aggregate_buckets_module_bucket_start_idx" ON "evolution_aggregate_buckets"("module", "bucket_start");

CREATE TABLE "evolution_findings" (
    "id" TEXT NOT NULL,
    "module" TEXT NOT NULL DEFAULT 'search',
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "status" "EvolutionFindingStatus" NOT NULL DEFAULT 'open',
    "anomaly_kind" TEXT NOT NULL,
    "defect_vs_availability" TEXT,
    "uncertainty_score" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "risk_score" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "high_impact" BOOLEAN NOT NULL DEFAULT false,
    "differential_impact_json" JSONB,
    "evidence_json" JSONB NOT NULL DEFAULT '{}',
    "deployment_id" TEXT,
    "tenant_key" TEXT NOT NULL DEFAULT 'default',
    "organisation_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "evolution_findings_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "evolution_findings_status_module_idx" ON "evolution_findings"("status", "module");
CREATE INDEX "evolution_findings_tenant_key_idx" ON "evolution_findings"("tenant_key");

CREATE TABLE "evolution_hypotheses" (
    "id" TEXT NOT NULL,
    "finding_id" TEXT NOT NULL,
    "statement" TEXT NOT NULL,
    "status" "EvolutionHypothesisStatus" NOT NULL DEFAULT 'proposed',
    "competing_with_id" TEXT,
    "support_score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "evidence_json" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evolution_hypotheses_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "evolution_hypotheses_finding_id_idx" ON "evolution_hypotheses"("finding_id");

CREATE TABLE "evolution_investigation_reports" (
    "id" TEXT NOT NULL,
    "finding_id" TEXT NOT NULL,
    "report_json" JSONB NOT NULL,
    "governance" "EvolutionGovernanceDecision" NOT NULL DEFAULT 'allow_investigate',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evolution_investigation_reports_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "evolution_investigation_reports_finding_id_idx" ON "evolution_investigation_reports"("finding_id");

CREATE TABLE "evolution_job_leases" (
    "id" TEXT NOT NULL,
    "job_kind" "EvolutionJobKind" NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "status" "EvolutionJobStatus" NOT NULL DEFAULT 'pending',
    "lease_owner" TEXT,
    "lease_expires_at" TIMESTAMPTZ(6),
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "last_error" TEXT,
    "result_json" JSONB,
    "started_at" TIMESTAMPTZ(6),
    "finished_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "evolution_job_leases_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "evolution_job_leases_idempotency_key_key" ON "evolution_job_leases"("idempotency_key");
CREATE INDEX "evolution_job_leases_job_kind_status_idx" ON "evolution_job_leases"("job_kind", "status");
CREATE INDEX "evolution_job_leases_lease_expires_at_idx" ON "evolution_job_leases"("lease_expires_at");

CREATE TABLE "evolution_repair_runs" (
    "id" TEXT NOT NULL,
    "finding_id" TEXT,
    "status" "EvolutionJobStatus" NOT NULL DEFAULT 'pending',
    "branch_name" TEXT,
    "draft_pr_url" TEXT,
    "preview_url" TEXT,
    "cost_units" INTEGER NOT NULL DEFAULT 0,
    "evidence_json" JSONB NOT NULL DEFAULT '{}',
    "test_results_json" JSONB NOT NULL DEFAULT '{}',
    "denial_reason" TEXT,
    "lesson_learned" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6),

    CONSTRAINT "evolution_repair_runs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "evolution_repair_runs_status_idx" ON "evolution_repair_runs"("status");
CREATE INDEX "evolution_repair_runs_finding_id_idx" ON "evolution_repair_runs"("finding_id");

CREATE TABLE "evolution_lessons" (
    "id" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "source_run_id" TEXT,
    "payload_json" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evolution_lessons_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "evolution_lessons_topic_idx" ON "evolution_lessons"("topic");

ALTER TABLE "evolution_hypotheses" ADD CONSTRAINT "evolution_hypotheses_finding_id_fkey" FOREIGN KEY ("finding_id") REFERENCES "evolution_findings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "evolution_investigation_reports" ADD CONSTRAINT "evolution_investigation_reports_finding_id_fkey" FOREIGN KEY ("finding_id") REFERENCES "evolution_findings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "evolution_repair_runs" ADD CONSTRAINT "evolution_repair_runs_finding_id_fkey" FOREIGN KEY ("finding_id") REFERENCES "evolution_findings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "evolution_control_state" ("id", "paused", "updated_at") VALUES ('singleton', false, CURRENT_TIMESTAMP);
