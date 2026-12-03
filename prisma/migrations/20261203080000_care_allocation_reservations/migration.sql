-- Care allocation: revisions, staffing slots, reservations, unavailability,
-- command receipts, scheduling exceptions, occurrence uniqueness, outbox leases.
-- Additive + remediation-safe. Exclusion constraint rejects overlapping active
-- commitments for the same worker resource key.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- CareShift revisions / staffing capacity / occurrence date alignment
ALTER TABLE "CareShift" ADD COLUMN IF NOT EXISTS "revision" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "CareShift" ADD COLUMN IF NOT EXISTS "requiredStaffingSlots" INTEGER NOT NULL DEFAULT 1;

-- Align occurrenceDate to DATE when still TIMESTAMP
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_name = 'CareShift'
      AND column_name = 'occurrenceDate'
      AND data_type = 'timestamp without time zone'
  ) THEN
    ALTER TABLE "CareShift"
      ALTER COLUMN "occurrenceDate" TYPE DATE
      USING ("occurrenceDate" AT TIME ZONE 'UTC')::date;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "care_staffing_slots" (
    "id" TEXT NOT NULL,
    "careShiftId" TEXT NOT NULL,
    "slotIndex" INTEGER NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'support_worker',
    "required" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'required',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "care_staffing_slots_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "care_staffing_slots_careShiftId_slotIndex_key"
  ON "care_staffing_slots"("careShiftId", "slotIndex");
CREATE INDEX IF NOT EXISTS "care_staffing_slots_careShiftId_status_idx"
  ON "care_staffing_slots"("careShiftId", "status");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'care_staffing_slots_careShiftId_fkey'
  ) THEN
    ALTER TABLE "care_staffing_slots"
      ADD CONSTRAINT "care_staffing_slots_careShiftId_fkey"
      FOREIGN KEY ("careShiftId") REFERENCES "CareShift"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "care_shift_reservations" (
    "id" TEXT NOT NULL,
    "careShiftId" TEXT NOT NULL,
    "staffingSlotId" TEXT NOT NULL,
    "workerProfileId" TEXT NOT NULL,
    "workerResourceKey" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'held',
    "holdExpiresAt" TIMESTAMP(3),
    "shiftOfferId" TEXT,
    "approvalRefsJson" JSONB NOT NULL DEFAULT '{}',
    "evidenceStatus" TEXT NOT NULL DEFAULT 'requires_review',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "releasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "care_shift_reservations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "care_shift_reservations_interval_valid" CHECK ("endsAt" > "startsAt")
);

CREATE INDEX IF NOT EXISTS "care_shift_reservations_careShiftId_status_idx"
  ON "care_shift_reservations"("careShiftId", "status");
CREATE INDEX IF NOT EXISTS "care_shift_reservations_staffingSlotId_status_idx"
  ON "care_shift_reservations"("staffingSlotId", "status");
CREATE INDEX IF NOT EXISTS "care_shift_reservations_workerResourceKey_startsAt_endsAt_idx"
  ON "care_shift_reservations"("workerResourceKey", "startsAt", "endsAt");
CREATE INDEX IF NOT EXISTS "care_shift_reservations_workerProfileId_status_idx"
  ON "care_shift_reservations"("workerProfileId", "status");
CREATE INDEX IF NOT EXISTS "care_shift_reservations_organisationId_status_idx"
  ON "care_shift_reservations"("organisationId", "status");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'care_shift_reservations_careShiftId_fkey'
  ) THEN
    ALTER TABLE "care_shift_reservations"
      ADD CONSTRAINT "care_shift_reservations_careShiftId_fkey"
      FOREIGN KEY ("careShiftId") REFERENCES "CareShift"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'care_shift_reservations_staffingSlotId_fkey'
  ) THEN
    ALTER TABLE "care_shift_reservations"
      ADD CONSTRAINT "care_shift_reservations_staffingSlotId_fkey"
      FOREIGN KEY ("staffingSlotId") REFERENCES "care_staffing_slots"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'care_shift_reservations_workerProfileId_fkey'
  ) THEN
    ALTER TABLE "care_shift_reservations"
      ADD CONSTRAINT "care_shift_reservations_workerProfileId_fkey"
      FOREIGN KEY ("workerProfileId") REFERENCES "WorkerProfile"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- One active commitment per staffing slot (held/confirmed occupy capacity)
CREATE UNIQUE INDEX IF NOT EXISTS "care_shift_reservations_active_slot_uidx"
  ON "care_shift_reservations"("staffingSlotId")
  WHERE "status" IN ('held', 'confirmed');

-- DB-enforced non-overlap for occupying reservations of the same worker resource
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'care_shift_reservations_no_overlap'
  ) THEN
    ALTER TABLE "care_shift_reservations"
      ADD CONSTRAINT "care_shift_reservations_no_overlap"
      EXCLUDE USING gist (
        "workerResourceKey" WITH =,
        tstzrange("startsAt" AT TIME ZONE 'UTC', "endsAt" AT TIME ZONE 'UTC', '[)') WITH &&
      )
      WHERE ("status" IN ('held', 'confirmed'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "worker_unavailability_blocks" (
    "id" TEXT NOT NULL,
    "workerProfileId" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Australia/Sydney',
    "reason" TEXT,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "worker_unavailability_blocks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "worker_unavailability_blocks_interval_valid" CHECK ("endsAt" > "startsAt")
);

CREATE INDEX IF NOT EXISTS "worker_unavailability_blocks_workerProfileId_startsAt_endsAt_idx"
  ON "worker_unavailability_blocks"("workerProfileId", "startsAt", "endsAt");
CREATE INDEX IF NOT EXISTS "worker_unavailability_blocks_organisationId_active_idx"
  ON "worker_unavailability_blocks"("organisationId", "active");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'worker_unavailability_blocks_workerProfileId_fkey'
  ) THEN
    ALTER TABLE "worker_unavailability_blocks"
      ADD CONSTRAINT "worker_unavailability_blocks_workerProfileId_fkey"
      FOREIGN KEY ("workerProfileId") REFERENCES "WorkerProfile"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "care_scheduling_command_receipts" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "careShiftId" TEXT,
    "resultStatus" TEXT NOT NULL,
    "resultJson" JSONB,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    CONSTRAINT "care_scheduling_command_receipts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "care_scheduling_command_receipts_scope_key"
  ON "care_scheduling_command_receipts"("organisationId", "action", "actorUserId", "idempotencyKey");
CREATE INDEX IF NOT EXISTS "care_scheduling_command_receipts_careShiftId_createdAt_idx"
  ON "care_scheduling_command_receipts"("careShiftId", "createdAt");
CREATE INDEX IF NOT EXISTS "care_scheduling_command_receipts_organisationId_createdAt_idx"
  ON "care_scheduling_command_receipts"("organisationId", "createdAt");

CREATE TABLE IF NOT EXISTS "care_scheduling_exceptions" (
    "id" TEXT NOT NULL,
    "careShiftId" TEXT,
    "organisationId" TEXT NOT NULL,
    "participantId" TEXT,
    "reasonCode" TEXT NOT NULL,
    "urgency" TEXT NOT NULL DEFAULT 'normal',
    "status" TEXT NOT NULL DEFAULT 'open',
    "evidenceJson" JSONB NOT NULL DEFAULT '{}',
    "responsibleOrgId" TEXT,
    "ownerUserId" TEXT,
    "deadlineAt" TIMESTAMP(3),
    "nextAction" TEXT,
    "resolutionHistoryJson" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    CONSTRAINT "care_scheduling_exceptions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "care_scheduling_exceptions_organisationId_status_urgency_idx"
  ON "care_scheduling_exceptions"("organisationId", "status", "urgency");
CREATE INDEX IF NOT EXISTS "care_scheduling_exceptions_careShiftId_status_idx"
  ON "care_scheduling_exceptions"("careShiftId", "status");
CREATE INDEX IF NOT EXISTS "care_scheduling_exceptions_ownerUserId_status_idx"
  ON "care_scheduling_exceptions"("ownerUserId", "status");
CREATE INDEX IF NOT EXISTS "care_scheduling_exceptions_deadlineAt_status_idx"
  ON "care_scheduling_exceptions"("deadlineAt", "status");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'care_scheduling_exceptions_careShiftId_fkey'
  ) THEN
    ALTER TABLE "care_scheduling_exceptions"
      ADD CONSTRAINT "care_scheduling_exceptions_careShiftId_fkey"
      FOREIGN KEY ("careShiftId") REFERENCES "CareShift"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- One materialised occurrence per recurring schedule date
CREATE UNIQUE INDEX IF NOT EXISTS "CareShift_recurringScheduleId_occurrenceDate_uidx"
  ON "CareShift"("recurringScheduleId", "occurrenceDate")
  WHERE "recurringScheduleId" IS NOT NULL AND "occurrenceDate" IS NOT NULL;

-- CloudEventOutbox lease / review fields
ALTER TABLE "cloud_event_outbox" ADD COLUMN IF NOT EXISTS "leaseOwner" TEXT;
ALTER TABLE "cloud_event_outbox" ADD COLUMN IF NOT EXISTS "leaseExpiresAt" TIMESTAMP(3);
ALTER TABLE "cloud_event_outbox" ADD COLUMN IF NOT EXISTS "ownershipToken" TEXT;
ALTER TABLE "cloud_event_outbox" ADD COLUMN IF NOT EXISTS "reviewStatus" TEXT;
CREATE INDEX IF NOT EXISTS "cloud_event_outbox_leaseExpiresAt_publishedAt_idx"
  ON "cloud_event_outbox"("leaseExpiresAt", "publishedAt");
