-- MapAble Connect Conferencing v0.1
-- Ensures telehealth room tables exist, extends them, adds ConnectSessionChatMessage.
-- Forward-only; feature flag MAPABLE_CONNECT_CONFERENCING_ENABLED remains default-off.

CREATE TABLE IF NOT EXISTS "TelehealthVideoRoom" (
  "id" TEXT PRIMARY KEY,
  "appointmentId" TEXT,
  "bookingId" TEXT,
  "provider" TEXT NOT NULL,
  "externalRoomId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'scheduled',
  "expiresAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "TelehealthRoomParticipant" (
  "id" TEXT PRIMARY KEY,
  "roomId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "joinedAt" TIMESTAMPTZ,
  CONSTRAINT "TelehealthRoomParticipant_roomId_fkey"
    FOREIGN KEY ("roomId") REFERENCES "TelehealthVideoRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "TelehealthRoomParticipant_roomId_userId_key"
  ON "TelehealthRoomParticipant" ("roomId", "userId");

CREATE TABLE IF NOT EXISTS "TelehealthRoomEvent" (
  "id" TEXT PRIMARY KEY,
  "roomId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "actorId" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "TelehealthRoomEvent_roomId_fkey"
    FOREIGN KEY ("roomId") REFERENCES "TelehealthVideoRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "TelehealthRecordingConsent" (
  "id" TEXT PRIMARY KEY,
  "roomId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "consented" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "TelehealthRecordingConsent_roomId_userId_key"
  ON "TelehealthRecordingConsent" ("roomId", "userId");

ALTER TABLE "TelehealthVideoRoom"
  ADD COLUMN IF NOT EXISTS "policyKind" TEXT,
  ADD COLUMN IF NOT EXISTS "sessionMode" TEXT,
  ADD COLUMN IF NOT EXISTS "waitingState" TEXT DEFAULT 'waiting',
  ADD COLUMN IF NOT EXISTS "participantSubjectId" TEXT,
  ADD COLUMN IF NOT EXISTS "scenarioId" TEXT,
  ADD COLUMN IF NOT EXISTS "providerRegion" TEXT,
  ADD COLUMN IF NOT EXISTS "recordingEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "transcriptionEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "aiProcessingEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "turnTakingSeconds" INTEGER,
  ADD COLUMN IF NOT EXISTS "responseTimeSeconds" INTEGER,
  ADD COLUMN IF NOT EXISTS "lowBandwidth" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "reconnectTokenHash" TEXT,
  ADD COLUMN IF NOT EXISTS "createdById" TEXT;

ALTER TABLE "TelehealthRoomParticipant"
  ADD COLUMN IF NOT EXISTS "displayName" TEXT,
  ADD COLUMN IF NOT EXISTS "waitingStatus" TEXT DEFAULT 'waiting',
  ADD COLUMN IF NOT EXISTS "cameraDefaultOff" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "micDefaultOff" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "identityVisible" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS "ConnectSessionChatMessage" (
  "id" TEXT PRIMARY KEY,
  "roomId" TEXT NOT NULL,
  "senderId" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "viaAac" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "ConnectSessionChatMessage_roomId_fkey"
    FOREIGN KEY ("roomId") REFERENCES "TelehealthVideoRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "ConnectSessionChatMessage_roomId_createdAt_idx"
  ON "ConnectSessionChatMessage" ("roomId", "createdAt");
