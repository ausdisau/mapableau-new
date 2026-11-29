-- Geographic service openings + two-way provider scheduling
-- Forward-only; gated by MAPABLE_SERVICE_OPENINGS_ENABLED.

ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'awaiting_source_confirmation';
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'interrupted';

ALTER TYPE "ApiScope" ADD VALUE IF NOT EXISTS 'openings_write';
ALTER TYPE "ApiScope" ADD VALUE IF NOT EXISTS 'openings_read';
ALTER TYPE "ApiScope" ADD VALUE IF NOT EXISTS 'booking_requests_read';
ALTER TYPE "ApiScope" ADD VALUE IF NOT EXISTS 'booking_responses_write';

DO $$ BEGIN
  CREATE TYPE "OpeningConfirmationMode" AS ENUM ('confirmed', 'requires_confirmation');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "OpeningLifecycleStatus" AS ENUM ('published', 'withdrawn', 'expired');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "OpeningSourceKind" AS ENUM ('partner_api', 'manual_form', 'read_only_integration');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "OpeningBookingStatus" AS ENUM (
    'requested',
    'held',
    'awaiting_source_confirmation',
    'confirmed',
    'declined',
    'cancelled',
    'interrupted',
    'change_proposed'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "OpeningChangeProposalStatus" AS ENUM (
    'pending_participant',
    'accepted_by_participant',
    'rejected_by_participant',
    'withdrawn_by_provider'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "OpeningConnectionMode" AS ENUM ('bidirectional', 'read_only', 'manual');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "service_openings" (
  "id" TEXT PRIMARY KEY,
  "organisationId" TEXT NOT NULL,
  "externalId" TEXT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "serviceType" TEXT NOT NULL,
  "serviceAreaCode" TEXT NOT NULL,
  "servesAreas" TEXT[] NOT NULL DEFAULT '{}',
  "placeTypes" TEXT[] NOT NULL DEFAULT '{}',
  "windowStart" TIMESTAMP(3) NOT NULL,
  "windowEnd" TIMESTAMP(3) NOT NULL,
  "timezone" TEXT NOT NULL DEFAULT 'Australia/Sydney',
  "totalCapacity" INTEGER NOT NULL,
  "remainingCapacity" INTEGER NOT NULL,
  "accessCapabilities" TEXT[] NOT NULL DEFAULT '{}',
  "priceCents" INTEGER,
  "currency" TEXT NOT NULL DEFAULT 'AUD',
  "travelBufferBeforeMinutes" INTEGER NOT NULL DEFAULT 0,
  "travelBufferAfterMinutes" INTEGER NOT NULL DEFAULT 0,
  "travelTerms" TEXT,
  "confirmationMode" "OpeningConfirmationMode" NOT NULL DEFAULT 'confirmed',
  "lastConfirmedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "status" "OpeningLifecycleStatus" NOT NULL DEFAULT 'published',
  "sourceKind" "OpeningSourceKind" NOT NULL DEFAULT 'partner_api',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "service_openings_organisationId_fkey"
    FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "service_openings_organisationId_externalId_key"
  ON "service_openings" ("organisationId", "externalId");
CREATE INDEX IF NOT EXISTS "service_openings_organisationId_status_serviceType_idx"
  ON "service_openings" ("organisationId", "status", "serviceType");
CREATE INDEX IF NOT EXISTS "service_openings_expiresAt_idx"
  ON "service_openings" ("expiresAt");
CREATE INDEX IF NOT EXISTS "service_openings_windowStart_windowEnd_idx"
  ON "service_openings" ("windowStart", "windowEnd");

CREATE TABLE IF NOT EXISTS "opening_bookings" (
  "id" TEXT PRIMARY KEY,
  "organisationId" TEXT NOT NULL,
  "openingId" TEXT NOT NULL,
  "participantId" TEXT NOT NULL,
  "bookingId" TEXT,
  "status" "OpeningBookingStatus" NOT NULL DEFAULT 'requested',
  "participantChoiceJson" JSONB NOT NULL,
  "disclosureSnapshotJson" JSONB NOT NULL DEFAULT '{}',
  "sharingConsentActive" BOOLEAN NOT NULL DEFAULT true,
  "placeType" TEXT NOT NULL,
  "placeLabel" TEXT,
  "suburbSlug" TEXT NOT NULL,
  "externalReference" TEXT,
  "holdExpiresAt" TIMESTAMP(3),
  "interruptionReason" TEXT,
  "nextStepsOfferedJson" JSONB,
  "providerNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "opening_bookings_organisationId_fkey"
    FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "opening_bookings_openingId_fkey"
    FOREIGN KEY ("openingId") REFERENCES "service_openings"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "opening_bookings_organisationId_status_idx"
  ON "opening_bookings" ("organisationId", "status");
CREATE INDEX IF NOT EXISTS "opening_bookings_participantId_status_idx"
  ON "opening_bookings" ("participantId", "status");
CREATE INDEX IF NOT EXISTS "opening_bookings_openingId_status_idx"
  ON "opening_bookings" ("openingId", "status");

CREATE TABLE IF NOT EXISTS "opening_change_proposals" (
  "id" TEXT PRIMARY KEY,
  "openingBookingId" TEXT NOT NULL,
  "status" "OpeningChangeProposalStatus" NOT NULL DEFAULT 'pending_participant',
  "proposedWorkerExternalId" TEXT,
  "proposedWindowStart" TIMESTAMP(3),
  "proposedWindowEnd" TIMESTAMP(3),
  "proposedPriceCents" INTEGER,
  "proposedAccessCapabilities" TEXT[] NOT NULL DEFAULT '{}',
  "providerNote" TEXT,
  "participantDecisionNote" TEXT,
  "decidedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "opening_change_proposals_openingBookingId_fkey"
    FOREIGN KEY ("openingBookingId") REFERENCES "opening_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "opening_change_proposals_openingBookingId_status_idx"
  ON "opening_change_proposals" ("openingBookingId", "status");

CREATE TABLE IF NOT EXISTS "opening_sync_events" (
  "id" TEXT PRIMARY KEY,
  "organisationId" TEXT NOT NULL,
  "sequence" BIGSERIAL NOT NULL,
  "eventType" TEXT NOT NULL,
  "externalId" TEXT,
  "revision" INTEGER,
  "payloadJson" JSONB NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "opening_sync_events_organisationId_fkey"
    FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "opening_sync_events_organisationId_sequence_key"
  ON "opening_sync_events" ("organisationId", "sequence");
CREATE INDEX IF NOT EXISTS "opening_sync_events_organisationId_sequence_idx"
  ON "opening_sync_events" ("organisationId", "sequence");

CREATE TABLE IF NOT EXISTS "provider_opening_connections" (
  "id" TEXT PRIMARY KEY,
  "organisationId" TEXT NOT NULL,
  "apiClientId" TEXT,
  "mode" "OpeningConnectionMode" NOT NULL DEFAULT 'bidirectional',
  "lastSuccessfulSyncAt" TIMESTAMP(3),
  "lastRejectedUpdateAt" TIMESTAMP(3),
  "lastRejectedReason" TEXT,
  "bookingsNeedingAttention" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "provider_opening_connections_organisationId_fkey"
    FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "provider_opening_connections_organisationId_key"
  ON "provider_opening_connections" ("organisationId");
