-- Align Care allocation enum types with Prisma, and backfill reservations
-- for existing assigned shifts so overlap protection covers legacy commitments.
-- Overlapping legacy assignments are skipped (logged via remediation script).

DO $$ BEGIN
  CREATE TYPE "CareStaffingSlotStatus" AS ENUM ('required', 'held', 'filled', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "CareReservationStatus" AS ENUM ('held', 'confirmed', 'cancelled', 'expired', 'replaced');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "CareSchedulingExceptionUrgency" AS ENUM ('low', 'normal', 'high', 'urgent');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "CareSchedulingExceptionStatus" AS ENUM ('open', 'in_progress', 'waiting_external', 'resolved', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'care_staffing_slots' AND column_name = 'status' AND udt_name = 'text'
  ) THEN
    ALTER TABLE "care_staffing_slots"
      ALTER COLUMN "status" DROP DEFAULT,
      ALTER COLUMN "status" TYPE "CareStaffingSlotStatus"
        USING ("status"::"CareStaffingSlotStatus"),
      ALTER COLUMN "status" SET DEFAULT 'required'::"CareStaffingSlotStatus";
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'care_shift_reservations' AND column_name = 'status' AND udt_name = 'text'
  ) THEN
    ALTER TABLE "care_shift_reservations"
      ALTER COLUMN "status" DROP DEFAULT,
      ALTER COLUMN "status" TYPE "CareReservationStatus"
        USING ("status"::"CareReservationStatus"),
      ALTER COLUMN "status" SET DEFAULT 'held'::"CareReservationStatus";
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'care_scheduling_exceptions' AND column_name = 'urgency' AND udt_name = 'text'
  ) THEN
    ALTER TABLE "care_scheduling_exceptions"
      ALTER COLUMN "urgency" DROP DEFAULT,
      ALTER COLUMN "urgency" TYPE "CareSchedulingExceptionUrgency"
        USING ("urgency"::"CareSchedulingExceptionUrgency"),
      ALTER COLUMN "urgency" SET DEFAULT 'normal'::"CareSchedulingExceptionUrgency";
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'care_scheduling_exceptions' AND column_name = 'status' AND udt_name = 'text'
  ) THEN
    ALTER TABLE "care_scheduling_exceptions"
      ALTER COLUMN "status" DROP DEFAULT,
      ALTER COLUMN "status" TYPE "CareSchedulingExceptionStatus"
        USING ("status"::"CareSchedulingExceptionStatus"),
      ALTER COLUMN "status" SET DEFAULT 'open'::"CareSchedulingExceptionStatus";
  END IF;
END $$;

INSERT INTO "care_staffing_slots" ("id", "careShiftId", "slotIndex", "role", "required", "status", "createdAt", "updatedAt")
SELECT
  'slot_bf_' || cs."id",
  cs."id",
  0,
  'primary_support_worker',
  true,
  CASE
    WHEN cs."workerProfileId" IS NOT NULL AND cs."status" NOT IN ('cancelled') THEN 'filled'::"CareStaffingSlotStatus"
    ELSE 'required'::"CareStaffingSlotStatus"
  END,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "CareShift" cs
WHERE NOT EXISTS (
  SELECT 1 FROM "care_staffing_slots" s
  WHERE s."careShiftId" = cs."id" AND s."slotIndex" = 0
);

DO $$
DECLARE
  rec RECORD;
  resource_key TEXT;
BEGIN
  FOR rec IN
    SELECT
      cs."id" AS shift_id,
      cs."workerProfileId" AS worker_profile_id,
      cs."organisationId" AS organisation_id,
      cs."startAt" AS starts_at,
      cs."endAt" AS ends_at,
      s."id" AS slot_id,
      wp."userId" AS user_id
    FROM "CareShift" cs
    JOIN "WorkerProfile" wp ON wp."id" = cs."workerProfileId"
    JOIN "care_staffing_slots" s ON s."careShiftId" = cs."id" AND s."slotIndex" = 0
    WHERE cs."workerProfileId" IS NOT NULL
      AND cs."status" NOT IN ('cancelled')
      AND cs."endAt" > cs."startAt"
      AND NOT EXISTS (
        SELECT 1
        FROM "care_shift_reservations" r
        WHERE r."careShiftId" = cs."id"
          AND r."status" IN ('held', 'confirmed')
      )
  LOOP
    resource_key := CASE
      WHEN rec.user_id IS NOT NULL AND rec.user_id <> '' THEN 'user:' || rec.user_id
      ELSE 'worker_profile:' || rec.worker_profile_id
    END;
    BEGIN
      INSERT INTO "care_shift_reservations" (
        "id",
        "careShiftId",
        "staffingSlotId",
        "workerProfileId",
        "workerResourceKey",
        "organisationId",
        "startsAt",
        "endsAt",
        "status",
        "approvalRefsJson",
        "evidenceStatus",
        "revision",
        "createdAt",
        "updatedAt"
      ) VALUES (
        'res_bf_' || rec.shift_id,
        rec.shift_id,
        rec.slot_id,
        rec.worker_profile_id,
        resource_key,
        rec.organisation_id,
        rec.starts_at,
        rec.ends_at,
        'confirmed'::"CareReservationStatus",
        jsonb_build_object(
          'backfilled', true,
          'source', '20261203093000_care_allocation_enums_and_backfill'
        ),
        'legacy_backfill',
        1,
        CURRENT_TIMESTAMP,
        CURRENT_TIMESTAMP
      );
    EXCEPTION
      WHEN exclusion_violation THEN
        NULL;
      WHEN unique_violation THEN
        NULL;
    END;
  END LOOP;
END $$;
