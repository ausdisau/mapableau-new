import { createHash } from "node:crypto";

import { Prisma, type CareRequestType } from "@prisma/client";

import { createAuditEvent } from "@/lib/audit/audit-event-service";
import { grantConsent, revokeConsent } from "@/lib/consent/consent-service";
import { checkExactPurposeConsent } from "@/lib/consent/exact-purpose-check";
import { prisma } from "@/lib/prisma";
import { recordDisclosureReceipt } from "@/lib/trust/fabric/receipt-service";
import type { AccessFieldCategory } from "@/lib/trust/fabric/types";
import type { ConsentScope } from "@/types/mapable";

import { IdempotencyKeyReusedError } from "./commitment";
import { normaliseTerm } from "./requirements";
import { SHAREABLE_FIELDS, type ShareableField } from "./sharing";

/**
 * Live commitment (participant-confirmed shift offers).
 *
 * The participant has seen the terms and the sharing card and confirmed. This
 * writes, in order:
 *   1. a consent record to the worker's organisation for exactly the ticked
 *      fields, for this purpose, expiring when the last shift ends;
 *   2. in one transaction: a care request, one unassigned shift per time, and
 *      one shift offer per shift, already confirmed by the participant.
 * The worker is assigned only when they accept (existing worker accept flow).
 * Nothing is disclosed at commit time: the worker reads the brief later, through
 * the exact-purpose consent check.
 */

/** Uses an existing consent scope until a dedicated care-brief scope has a migration. */
export const SHIFT_BRIEF_SCOPE: ConsentScope = "care.accessibility_share";
export const SHIFT_BRIEF_PURPOSE_PREFIX = "care.shift_brief";
const OFFER_KEY_PREFIX = "cm";
const MAX_OFFER_HOLD_MS = 72 * 60 * 60 * 1000;

const FIELD_CATEGORY: Record<ShareableField, AccessFieldCategory> = {
  preferred_name: "identity_contact",
  communication_summary: "communication_preferences",
  what_matters_today: "other_support_profile",
  access_requirements: "access_requirements",
  meeting_point: "identity_contact",
  phone_number: "identity_contact",
};

const REQUEST_TYPE_BY_SUPPORT: Array<[string, CareRequestType]> = [
  ["personal care", "personal_care"],
  ["community access", "community_access"],
  ["appointment support", "appointment_support"],
  ["household assistance", "domestic_assistance"],
  ["domestic assistance", "domestic_assistance"],
  ["meal support", "meal_preparation"],
  ["meal preparation", "meal_preparation"],
  ["employment support", "employment_support"],
  ["capacity building", "skill_building"],
  ["overnight support", "overnight_support"],
];

export function requestTypeFor(supportTypes: string[]): CareRequestType {
  for (const value of supportTypes) {
    const term = normaliseTerm(value);
    const found = REQUEST_TYPE_BY_SUPPORT.find(([label]) => label === term);
    if (found) return found[1];
  }
  return "other";
}

export type LiveCommitInput = {
  participantId: string;
  idempotencyKey: string;
  worker: {
    workerProfileId: string;
    organisationId: string;
    displayName: string;
  };
  times: Array<{ occurrenceId: string; startAt: string; endAt: string }>;
  supportTypes: string[];
  backupRule: string;
  sharedFields: ShareableField[];
  /** Values for the ticked fields only, gathered from what the person entered. */
  briefValues: Partial<Record<ShareableField, string>>;
  now?: Date;
};

export type LiveCommitResult = {
  careRequestId: string;
  offerIds: string[];
  consentRecordId: string;
  replayed: boolean;
  status: "awaiting_worker";
};

/** Participant-scoped, so one person's key can never collide with another's. */
export function commitmentKeyBase(participantId: string, idempotencyKey: string): string {
  return createHash("sha256").update(`${participantId}:${idempotencyKey}`).digest("hex").slice(0, 32);
}

function offerKey(base: string, occurrenceId: string): string {
  return `${OFFER_KEY_PREFIX}:${base}:${occurrenceId}`;
}

export function briefPurpose(base: string): string {
  return `${SHIFT_BRIEF_PURPOSE_PREFIX}:${base}`;
}

function payloadHashFor(input: LiveCommitInput): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        participantId: input.participantId,
        workerProfileId: input.worker.workerProfileId,
        times: input.times.map((time) => [time.occurrenceId, time.startAt, time.endAt]),
        sharedFields: [...input.sharedFields].sort(),
        backupRule: input.backupRule,
      }),
    )
    .digest("hex");
}

async function findExisting(base: string, participantId: string) {
  return prisma.shiftOffer.findMany({
    where: { participantId, idempotencyKey: { startsWith: `${OFFER_KEY_PREFIX}:${base}:` } },
    select: { id: true, status: true, payloadHash: true, careShift: { select: { careRequestId: true } } },
    orderBy: { createdAt: "asc" },
  });
}

async function replayOrThrow(
  base: string,
  input: LiveCommitInput,
  payloadHash: string,
): Promise<LiveCommitResult | null> {
  const existing = await findExisting(base, input.participantId);
  if (existing.length === 0) return null;
  if (existing.some((offer) => offer.payloadHash !== payloadHash)) {
    throw new IdempotencyKeyReusedError();
  }
  if (existing.every((offer) => offer.status === "withdrawn")) {
    throw new Error("COMMITMENT_WITHDRAWN");
  }
  const consent = await prisma.consentRecord.findFirst({
    where: { subjectUserId: input.participantId, purpose: briefPurpose(base) },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  return {
    careRequestId: existing[0].careShift.careRequestId,
    offerIds: existing.map((offer) => offer.id),
    consentRecordId: consent?.id ?? "",
    replayed: true,
    status: "awaiting_worker",
  };
}

export async function commitCareMatchLive(input: LiveCommitInput): Promise<LiveCommitResult> {
  if (input.times.length === 0) throw new Error("NO_TIMES_CHOSEN");
  const now = input.now ?? new Date();
  const base = commitmentKeyBase(input.participantId, input.idempotencyKey);
  const payloadHash = payloadHashFor(input);

  const replay = await replayOrThrow(base, input, payloadHash);
  if (replay) return replay;

  const sorted = [...input.times].sort((a, b) => a.startAt.localeCompare(b.startAt));
  const lastEnd = new Date(sorted.at(-1)!.endAt);
  const firstStart = new Date(sorted[0].startAt);
  if (firstStart <= now) throw new Error("TIME_IN_PAST");

  const consent = await grantConsent({
    subjectUserId: input.participantId,
    grantedToOrganisationId: input.worker.organisationId,
    scope: SHIFT_BRIEF_SCOPE,
    purpose: briefPurpose(base),
    expiryDate: lastEnd,
    createdById: input.participantId,
    shareMode: "once",
    recipientType: "organisation",
    dataScope: [...input.sharedFields],
    sourceAction: "care.matching.commit",
    // Nothing is disclosed now; the worker's brief read records its own receipt.
    recordDisclosureOnGrant: false,
  });

  const brief = Object.fromEntries(
    input.sharedFields
      .filter((field) => input.briefValues[field]?.trim())
      .map((field) => [field, input.briefValues[field]!.trim().slice(0, 1000)]),
  );

  try {
    const created = await prisma.$transaction(async (tx) => {
      const request = await tx.careRequest.create({
        data: {
          participantId: input.participantId,
          createdById: input.participantId,
          requestType: requestTypeFor(input.supportTypes),
          // Generic on purpose: titles are shown to workers without a consent check.
          title: "Support request",
          description: "",
          preferredDate: firstStart,
          status: "awaiting_provider_response",
          assignedOrganisationId: input.worker.organisationId,
          shareAccessibility: false,
          intakeMetadata: {
            source: "care_matching",
            backupRule: input.backupRule,
            occurrenceCount: sorted.length,
          },
        },
        select: { id: true },
      });

      const offerIds: string[] = [];
      for (const time of sorted) {
        const start = new Date(time.startAt);
        const shift = await tx.careShift.create({
          data: {
            careRequestId: request.id,
            participantId: input.participantId,
            organisationId: input.worker.organisationId,
            startAt: start,
            endAt: new Date(time.endAt),
            status: "scheduled",
            participantApprovalStatus: "approved",
            workerAcceptanceStatus: "pending",
            // Read only through readShiftBriefForWorker, which checks consent.
            // Kept off the `summary` key that older worker views display.
            accessRequirementsSnapshot: { shiftBrief: { fields: brief, consentPurpose: briefPurpose(base) } },
          },
          select: { id: true },
        });
        const offer = await tx.shiftOffer.create({
          data: {
            careShiftId: shift.id,
            workerProfileId: input.worker.workerProfileId,
            participantId: input.participantId,
            status: "awaiting_worker",
            participantConfirmedAt: now,
            payloadHash,
            idempotencyKey: offerKey(base, time.occurrenceId),
            expiresAt: new Date(Math.min(start.getTime(), now.getTime() + MAX_OFFER_HOLD_MS)),
          },
          select: { id: true },
        });
        offerIds.push(offer.id);
      }
      return { careRequestId: request.id, offerIds };
    });

    await createAuditEvent({
      actorUserId: input.participantId,
      participantId: input.participantId,
      organisationId: input.worker.organisationId,
      action: "care.matching.commitment_created",
      entityType: "CareRequest",
      entityId: created.careRequestId,
      metadata: {
        offerCount: created.offerIds.length,
        sharedFieldCount: input.sharedFields.length,
        backupRule: input.backupRule,
      },
    });

    return { ...created, consentRecordId: consent.id, replayed: false, status: "awaiting_worker" };
  } catch (error) {
    // Nothing was created, so the consent must not outlive the attempt.
    await revokeConsent(consent.id, input.participantId).catch((revokeError) => {
      console.error("[care-matching] consent revoke after failed commit", revokeError);
    });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      // A concurrent double tap won the race: replay what it created.
      const replayAfterRace = await replayOrThrow(base, input, payloadHash);
      if (replayAfterRace) return replayAfterRace;
    }
    throw error;
  }
}

/**
 * Withdraw before the worker accepts. Pending offers are withdrawn, their
 * unassigned shifts cancelled and the brief consent revoked. Shifts a worker
 * has already accepted are left for the normal cancellation process.
 */
export async function withdrawCareMatchCommitment(params: {
  participantId: string;
  careRequestId: string;
}): Promise<{ withdrawnOffers: number; acceptedShiftsUnchanged: number; consentsRevoked: number }> {
  const offers = await prisma.shiftOffer.findMany({
    where: {
      participantId: params.participantId,
      idempotencyKey: { startsWith: `${OFFER_KEY_PREFIX}:` },
      careShift: { careRequestId: params.careRequestId },
    },
    select: { id: true, status: true, idempotencyKey: true, careShiftId: true },
  });
  if (offers.length === 0) throw new Error("COMMITMENT_NOT_FOUND");

  const pending = offers.filter((offer) => offer.status === "awaiting_worker");
  const accepted = offers.filter((offer) => offer.status === "accepted").length;

  await prisma.$transaction(async (tx) => {
    for (const offer of pending) {
      const claimed = await tx.shiftOffer.updateMany({
        where: { id: offer.id, status: "awaiting_worker" },
        data: { status: "withdrawn" },
      });
      if (claimed.count === 1) {
        await tx.careShift.updateMany({
          where: { id: offer.careShiftId, workerProfileId: null },
          data: { status: "cancelled", workerAcceptanceStatus: "withdrawn" },
        });
      }
    }
    if (accepted === 0) {
      await tx.careRequest.updateMany({
        where: { id: params.careRequestId, participantId: params.participantId },
        data: { status: "cancelled" },
      });
    }
  });

  const base = offers[0].idempotencyKey.split(":")[1];
  let consentsRevoked = 0;
  if (accepted === 0 && base) {
    const consents = await prisma.consentRecord.findMany({
      where: { subjectUserId: params.participantId, purpose: briefPurpose(base), status: "active" },
      select: { id: true },
    });
    for (const record of consents) {
      await revokeConsent(record.id, params.participantId);
      consentsRevoked += 1;
    }
  }

  await createAuditEvent({
    actorUserId: params.participantId,
    participantId: params.participantId,
    action: "care.matching.commitment_withdrawn",
    entityType: "CareRequest",
    entityId: params.careRequestId,
    metadata: { withdrawnOffers: pending.length, acceptedShiftsUnchanged: accepted, consentsRevoked },
  });

  return { withdrawnOffers: pending.length, acceptedShiftsUnchanged: accepted, consentsRevoked };
}

export type ShiftBrief =
  | { allowed: false; reason: string }
  | {
      allowed: true;
      fields: Array<{ key: ShareableField; label: string; value: string }>;
      expiresAt: string;
    };

/**
 * The worker's shift-ready brief. Shown only to the offered worker, only while
 * the offer is open or accepted and before the shift ends, and only for fields
 * an active exact-purpose consent still covers. Each read records a receipt.
 */
export async function readShiftBriefForWorker(params: {
  offerId: string;
  workerUserId: string;
  now?: Date;
}): Promise<ShiftBrief> {
  const now = params.now ?? new Date();
  const offer = await prisma.shiftOffer.findFirst({
    where: {
      id: params.offerId,
      status: { in: ["awaiting_worker", "accepted"] },
      workerProfile: { userId: params.workerUserId, active: true },
    },
    select: {
      participantId: true,
      status: true,
      expiresAt: true,
      careShift: { select: { endAt: true, organisationId: true, accessRequirementsSnapshot: true } },
    },
  });
  if (!offer) return { allowed: false, reason: "No open offer for you." };
  if (offer.status === "awaiting_worker" && offer.expiresAt <= now) {
    return { allowed: false, reason: "This offer has expired." };
  }
  if (offer.careShift.endAt <= now) return { allowed: false, reason: "The shift has ended, so the brief has expired." };

  const snapshot = offer.careShift.accessRequirementsSnapshot as
    | { shiftBrief?: { fields?: Record<string, string>; consentPurpose?: string } }
    | null;
  const stored = snapshot?.shiftBrief;
  if (!stored?.consentPurpose || !stored.fields) return { allowed: false, reason: "No brief was shared for this shift." };

  const keys = Object.keys(stored.fields).filter(
    (key): key is ShareableField => key in SHAREABLE_FIELDS,
  );
  const consent = await checkExactPurposeConsent({
    subjectUserId: offer.participantId,
    scope: SHIFT_BRIEF_SCOPE,
    purpose: stored.consentPurpose,
    grantedToOrganisationId: offer.careShift.organisationId,
    requestedFields: keys,
  });
  if (!consent.allowed) return { allowed: false, reason: "The participant's permission to share this brief is not active." };

  await recordDisclosureReceipt({
    actorUserId: params.workerUserId,
    participantId: offer.participantId,
    organisationId: offer.careShift.organisationId,
    purpose: stored.consentPurpose,
    fieldCategories: [...new Set(keys.map((key) => FIELD_CATEGORY[key]))],
    consentRecordId: consent.consentRecordId,
    expiresAt: offer.careShift.endAt,
  });

  return {
    allowed: true,
    fields: keys.map((key) => ({ key, label: SHAREABLE_FIELDS[key].label, value: stored.fields![key] })),
    expiresAt: offer.careShift.endAt.toISOString(),
  };
}
