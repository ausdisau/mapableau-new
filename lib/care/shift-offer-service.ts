import { randomUUID } from "crypto";

import { assertOrganisationAccess } from "@/lib/api/phase3-scope";
import { createAuditEvent } from "@/lib/audit/audit-event-service";
import type { CurrentUser } from "@/lib/auth/current-user";
import {
  executeCareAllocationCommand,
  executeParticipantOfferConfirm,
  hashMaterialTerms,
} from "@/lib/care/allocation";
import { resolveWorkerResourceKey } from "@/lib/care/allocation/worker-identity";
import { assertWorkerEvidenceEligible } from "@/lib/care/worker-eligibility";
import { providerWorkforceConfig } from "@/lib/config/provider-workforce";
import { prisma } from "@/lib/prisma";

function dayName(date: Date) {
  return date
    .toLocaleDateString("en-AU", {
      weekday: "long",
      timeZone: "Australia/Sydney",
    })
    .toUpperCase();
}

function timeValue(date: Date) {
  return date.toLocaleTimeString("en-AU", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Australia/Sydney",
  });
}

/**
 * Availability and conflict checks resolve linked profiles to a stable resource key
 * so one person cannot accept overlapping work via multiple org profiles.
 */
export async function checkWorkerAvailability(input: {
  workerProfileId: string;
  startAt: Date;
  endAt: Date;
  excludeShiftId?: string;
}) {
  if (
    !providerWorkforceConfig.providerCloudEnabled ||
    !providerWorkforceConfig.workerMatchingEnabled ||
    providerWorkforceConfig.automaticAssignmentEnabled
  ) {
    throw new Error("WORKER_MATCHING_DISABLED");
  }

  const profile = await prisma.workerProfile.findUnique({
    where: { id: input.workerProfileId },
    select: { id: true, userId: true },
  });
  if (!profile) {
    return {
      available: false,
      reasonCodes: ["WORKER_NOT_FOUND"],
    };
  }
  const resourceKey = resolveWorkerResourceKey(profile);

  const linkedProfileIds = profile.userId
    ? (
        await prisma.workerProfile.findMany({
          where: { userId: profile.userId, active: true },
          select: { id: true },
        })
      ).map((p) => p.id)
    : [profile.id];

  const [window, conflictShift, conflictReservation, unavailability] =
    await Promise.all([
      prisma.availabilityWindow.findFirst({
        where: {
          workerProfileId: input.workerProfileId,
          active: true,
          dayOfWeek: dayName(input.startAt) as
            | "MONDAY"
            | "TUESDAY"
            | "WEDNESDAY"
            | "THURSDAY"
            | "FRIDAY"
            | "SATURDAY"
            | "SUNDAY",
          startTime: { lte: timeValue(input.startAt) },
          endTime: { gte: timeValue(input.endAt) },
          effectiveFrom: { lte: input.startAt },
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: input.endAt } }],
        },
      }),
      prisma.careShift.findFirst({
        where: {
          workerProfileId: { in: linkedProfileIds },
          id: input.excludeShiftId ? { not: input.excludeShiftId } : undefined,
          status: { notIn: ["cancelled", "completed"] },
          startAt: { lt: input.endAt },
          endAt: { gt: input.startAt },
        },
      }),
      prisma.careShiftReservation.findFirst({
        where: {
          workerResourceKey: resourceKey,
          status: { in: ["held", "confirmed"] },
          careShiftId: input.excludeShiftId
            ? { not: input.excludeShiftId }
            : undefined,
          startsAt: { lt: input.endAt },
          endsAt: { gt: input.startAt },
        },
      }),
      prisma.workerUnavailabilityBlock.findFirst({
        where: {
          workerProfileId: { in: linkedProfileIds },
          active: true,
          startsAt: { lt: input.endAt },
          endsAt: { gt: input.startAt },
        },
      }),
    ]);

  return {
    available: Boolean(window) && !conflictShift && !conflictReservation && !unavailability,
    reasonCodes: [
      ...(!window ? ["WORKER_AVAILABILITY_MISSING"] : []),
      ...(conflictShift || conflictReservation
        ? ["WORKER_SCHEDULING_CONFLICT"]
        : []),
      ...(unavailability ? ["WORKER_UNAVAILABLE"] : []),
    ],
  };
}

export async function createShiftOffer(input: {
  actor: CurrentUser;
  careShiftId: string;
  workerProfileId: string;
  idempotencyKey: string;
  requiredCredentialTypes: string[];
  expiresAt: Date;
}) {
  const shift = await prisma.careShift.findUnique({
    where: { id: input.careShiftId },
  });
  if (!shift) throw new Error("SHIFT_NOT_FOUND");
  if (shift.status === "cancelled") {
    throw new Error("SHIFT_CANCELLED");
  }
  await assertOrganisationAccess(
    input.actor,
    shift.organisationId,
    "care:manage:org",
  );
  await assertWorkerEvidenceEligible(
    input.workerProfileId,
    input.requiredCredentialTypes,
  );
  const availability = await checkWorkerAvailability({
    workerProfileId: input.workerProfileId,
    startAt: shift.startAt,
    endAt: shift.endAt,
    excludeShiftId: shift.id,
  });
  if (!availability.available) {
    throw new Error(availability.reasonCodes[0] ?? "WORKER_UNAVAILABLE");
  }

  const payloadHash = hashMaterialTerms({
    careShiftId: shift.id,
    organisationId: shift.organisationId,
    participantId: shift.participantId,
    workerProfileId: input.workerProfileId,
    startAt: shift.startAt.toISOString(),
    endAt: shift.endAt.toISOString(),
    location: shift.location,
    tasks: shift.tasks,
    accessRequirementsSnapshot: shift.accessRequirementsSnapshot,
    staffingSlotIndex: 0,
    requiredStaffingSlots: shift.requiredStaffingSlots ?? 1,
    revision: shift.revision ?? 1,
  });

  const offer = await prisma.shiftOffer.upsert({
    where: { idempotencyKey: input.idempotencyKey },
    create: {
      careShiftId: shift.id,
      workerProfileId: input.workerProfileId,
      participantId: shift.participantId,
      missionId: shift.missionId,
      payloadHash,
      idempotencyKey: input.idempotencyKey,
      expiresAt: input.expiresAt,
    },
    update: {},
  });
  await createAuditEvent({
    actorUserId: input.actor.id,
    actorRole: input.actor.primaryRole,
    participantId: shift.participantId,
    organisationId: shift.organisationId,
    action: "care.shift_offer.created",
    entityType: "ShiftOffer",
    entityId: offer.id,
    metadata: {
      missionId: shift.missionId,
      workerProfileId: input.workerProfileId,
      payloadHash,
    },
  });
  return offer;
}

export async function participantConfirmShiftOffer(input: {
  offerId: string;
  participantId: string;
  actor?: CurrentUser;
  idempotencyKey?: string;
}) {
  const actor: CurrentUser =
    input.actor ??
    ({
      id: input.participantId,
      email: "",
      name: "",
      phone: null,
      timezone: "Australia/Sydney",
      locale: "en-AU",
      primaryRole: "participant",
      roles: ["participant"],
    } as CurrentUser);

  await executeParticipantOfferConfirm({
    actor,
    offerId: input.offerId,
    idempotencyKey: input.idempotencyKey ?? randomUUID(),
  });
}

export async function workerAcceptShiftOffer(input: {
  offerId: string;
  workerUserId: string;
  actor?: CurrentUser;
  idempotencyKey?: string;
  expectedShiftRevision?: number;
}) {
  const actor: CurrentUser =
    input.actor ??
    ({
      id: input.workerUserId,
      email: "",
      name: "",
      phone: null,
      timezone: "Australia/Sydney",
      locale: "en-AU",
      primaryRole: "support_worker",
      roles: ["support_worker"],
    } as CurrentUser);

  const result = await executeCareAllocationCommand(actor, {
    type: "accept_offer",
    offerId: input.offerId,
    expectedShiftRevision: input.expectedShiftRevision,
    idempotencyKey: input.idempotencyKey ?? randomUUID(),
  });

  return {
    offerId: result.offerId ?? input.offerId,
    shift: result.shift!,
    reservationId: result.reservationId,
    replayed: result.replayed,
  };
}
