import { randomUUID } from "crypto";

import type { CareShift, Prisma } from "@prisma/client";

import { createAuditEvent } from "@/lib/audit/audit-event-service";
import type { CurrentUser } from "@/lib/auth/current-user";
import {
  careAllocationCommandSchema,
  type CareAllocationCommand,
} from "@/lib/care/allocation/commands";
import { assertWorkerEligibleForAllocation } from "@/lib/care/allocation/eligibility";
import { CareAllocationError } from "@/lib/care/allocation/errors";
import {
  assertCareAllocationMutationsEnabled,
  isCareAllocationMultiWorkerEnabled,
} from "@/lib/care/allocation/gates";
import { hashCommandInput, hashMaterialTerms } from "@/lib/care/allocation/material-terms";
import {
  assertAllocationPermission,
  assertParticipantDecisionPermission,
} from "@/lib/care/allocation/permissions";
import {
  ensurePrimaryStaffingSlot,
  isOverlapConstraintError,
  isTransientPrismaError,
  loadWorkerProfileOrThrow,
  lockCareShiftForUpdate,
  reclaimExpiredHolds,
} from "@/lib/care/allocation/reservations";
import { resolveTenantIdForOrganisation } from "@/lib/care/allocation/tenant";
import { appendCloudEvent } from "@/lib/platform/event-outbox-service";
import { prisma } from "@/lib/prisma";

const MAX_TX_RETRIES = 3;

const ASSIGNABLE_FOR_CHECK_IN = new Set([
  "worker_assigned",
  "confirmed",
  "worker_en_route",
]);

const AMEND_FORBIDDEN_STATUSES = new Set([
  "cancelled",
  "completed",
  "approved",
]);

type CommandResult = {
  ok: true;
  action: CareAllocationCommand["type"];
  careShiftId: string;
  replayed?: boolean;
  shift?: CareShift;
  reservationId?: string;
  offerId?: string;
  exceptionId?: string;
  historical?: boolean;
  message?: string;
};

async function loadShiftOrThrow(
  tx: Prisma.TransactionClient | typeof prisma,
  careShiftId: string,
) {
  const shift = await tx.careShift.findUnique({
    where: { id: careShiftId },
    include: {
      staffingSlots: true,
      reservations: {
        where: { status: { in: ["held", "confirmed"] } },
      },
    },
  });
  if (!shift) {
    throw new CareAllocationError("Care shift not found", "NOT_FOUND");
  }
  return shift;
}

async function reloadShift(
  tx: Prisma.TransactionClient,
  careShiftId: string,
): Promise<CareShift> {
  return tx.careShift.findUniqueOrThrow({ where: { id: careShiftId } });
}

function assertExpectedRevision(
  shift: { id: string; revision: number; status: string },
  expected?: number,
) {
  if (expected != null && shift.revision !== expected) {
    throw new CareAllocationError(
      "Shift revision mismatch",
      "STALE_VERSION",
      { expected, actual: shift.revision },
    );
  }
}

async function optimisticShiftUpdate(
  tx: Prisma.TransactionClient,
  shift: { id: string; revision: number },
  data: Prisma.CareShiftUncheckedUpdateManyInput,
): Promise<CareShift> {
  const updated = await tx.careShift.updateMany({
    where: { id: shift.id, revision: shift.revision },
    data: {
      ...data,
      revision: { increment: 1 },
    },
  });
  if (updated.count !== 1) {
    throw new CareAllocationError(
      "Shift revision mismatch",
      "STALE_VERSION",
      { expected: shift.revision },
    );
  }
  return reloadShift(tx, shift.id);
}

async function allRequiredStaffingSlotsFilled(
  tx: Prisma.TransactionClient,
  careShiftId: string,
): Promise<boolean> {
  const requiredSlots = await tx.careStaffingSlot.findMany({
    where: { careShiftId, required: true },
    select: { status: true },
  });
  if (requiredSlots.length > 0) {
    return requiredSlots.every((slot) => slot.status === "filled");
  }
  const shift = await tx.careShift.findUnique({
    where: { id: careShiftId },
    select: { requiredStaffingSlots: true },
  });
  const requiredCount = shift?.requiredStaffingSlots ?? 1;
  const confirmedCount = await tx.careShiftReservation.count({
    where: { careShiftId, status: "confirmed" },
  });
  return confirmedCount >= requiredCount;
}

async function findReceipt(
  tx: Prisma.TransactionClient,
  input: {
    organisationId: string;
    actorUserId: string;
    action: string;
    idempotencyKey: string;
  },
) {
  return tx.careSchedulingCommandReceipt.findUnique({
    where: {
      organisationId_action_actorUserId_idempotencyKey: {
        organisationId: input.organisationId,
        action: input.action,
        actorUserId: input.actorUserId,
        idempotencyKey: input.idempotencyKey,
      },
    },
  });
}

async function writeReceipt(
  tx: Prisma.TransactionClient,
  input: {
    organisationId: string;
    actorUserId: string;
    action: string;
    idempotencyKey: string;
    inputHash: string;
    careShiftId?: string;
    resultStatus: string;
    resultJson: CommandResult;
    errorCode?: string;
  },
) {
  return tx.careSchedulingCommandReceipt.create({
    data: {
      organisationId: input.organisationId,
      actorUserId: input.actorUserId,
      action: input.action,
      idempotencyKey: input.idempotencyKey,
      inputHash: input.inputHash,
      careShiftId: input.careShiftId,
      resultStatus: input.resultStatus,
      resultJson: input.resultJson as unknown as Prisma.InputJsonValue,
      errorCode: input.errorCode,
      completedAt: new Date(),
    },
  });
}

async function enqueueAllocationEvent(
  tx: Prisma.TransactionClient,
  input: {
    organisationId: string;
    participantId: string;
    careShiftId: string;
    eventType: string;
    payload: Record<string, unknown>;
    missionId?: string | null;
  },
) {
  const tenantId = await resolveTenantIdForOrganisation(
    tx,
    input.organisationId,
  );
  if (!tenantId) return;
  await appendCloudEvent(tx, {
    id: randomUUID(),
    type: input.eventType,
    version: 1,
    occurredAt: new Date().toISOString(),
    tenantId,
    participantId: input.participantId,
    missionId: input.missionId ?? undefined,
    sourceModule: "care.allocation",
    sourceEntityId: input.careShiftId,
    correlationId: randomUUID(),
    traceId: randomUUID(),
    topic: "care.allocation",
    payload: input.payload,
  });
}

async function openSchedulingException(
  tx: Prisma.TransactionClient,
  input: {
    careShiftId: string;
    organisationId: string;
    participantId: string;
    reasonCode: string;
    urgency?: "low" | "normal" | "high" | "urgent";
    nextAction: string;
    evidence?: Record<string, unknown>;
    ownerUserId?: string;
    deadlineAt?: Date;
  },
) {
  return tx.careSchedulingException.create({
    data: {
      careShiftId: input.careShiftId,
      organisationId: input.organisationId,
      participantId: input.participantId,
      reasonCode: input.reasonCode,
      urgency: input.urgency ?? "normal",
      status: "open",
      evidenceJson: (input.evidence ?? {}) as Prisma.InputJsonValue,
      responsibleOrgId: input.organisationId,
      ownerUserId: input.ownerUserId,
      deadlineAt: input.deadlineAt,
      nextAction: input.nextAction,
      resolutionHistoryJson: [
        {
          at: new Date().toISOString(),
          action: "opened",
          reasonCode: input.reasonCode,
        },
      ] as Prisma.InputJsonValue,
    },
  });
}

async function invalidateOutstandingOffers(
  tx: Prisma.TransactionClient,
  careShiftId: string,
  exceptOfferId?: string,
) {
  await tx.shiftOffer.updateMany({
    where: {
      careShiftId,
      status: {
        in: ["awaiting_participant", "awaiting_worker"],
      },
      ...(exceptOfferId ? { id: { not: exceptOfferId } } : {}),
    },
    data: { status: "revoked" },
  });
}

async function resolveReservationToRelease(
  tx: Prisma.TransactionClient,
  shift: Awaited<ReturnType<typeof loadShiftOrThrow>>,
  reservationId?: string,
) {
  if (reservationId) {
    const targeted = await tx.careShiftReservation.findFirst({
      where: {
        id: reservationId,
        careShiftId: shift.id,
        status: { in: ["held", "confirmed"] },
      },
      include: { staffingSlot: true },
    });
    if (!targeted) {
      throw new CareAllocationError("Reservation not found", "NOT_FOUND");
    }
    return targeted;
  }

  const primarySlot = await tx.careStaffingSlot.findFirst({
    where: { careShiftId: shift.id, slotIndex: 0 },
  });
  if (primarySlot) {
    const onPrimary = await tx.careShiftReservation.findFirst({
      where: {
        staffingSlotId: primarySlot.id,
        status: { in: ["held", "confirmed"] },
      },
      include: { staffingSlot: true },
      orderBy: { createdAt: "desc" },
    });
    if (onPrimary) return onPrimary;
  }

  if (shift.workerProfileId) {
    const forWorker = await tx.careShiftReservation.findFirst({
      where: {
        careShiftId: shift.id,
        workerProfileId: shift.workerProfileId,
        status: { in: ["held", "confirmed"] },
      },
      include: { staffingSlot: true },
      orderBy: { createdAt: "desc" },
    });
    if (forWorker) return forWorker;
  }

  throw new CareAllocationError(
    "No active assignment reservation to cancel",
    "INVALID_STATE",
  );
}

async function confirmReservationInTx(input: {
  tx: Prisma.TransactionClient;
  actor: CurrentUser;
  shift: Awaited<ReturnType<typeof loadShiftOrThrow>>;
  workerProfileId: string;
  staffingSlotId?: string;
  slotIndex?: number;
  shiftOfferId?: string;
  hold?: boolean;
  holdExpiresAt?: Date;
  evidenceStatus?: string;
  workerAcceptance: "pending" | "accepted";
  requiredCredentialTypes?: string[];
  markOccurrenceAssigned?: boolean;
}): Promise<{ reservationId: string; shift: CareShift }> {
  const {
    tx,
    shift,
    markOccurrenceAssigned = true,
    requiredCredentialTypes = [],
  } = input;

  if (shift.status === "cancelled") {
    throw new CareAllocationError(
      "Cannot allocate a cancelled occurrence",
      "INVALID_STATE",
    );
  }
  if (
    shift.requiredStaffingSlots > 1 &&
    !isCareAllocationMultiWorkerEnabled()
  ) {
    throw new CareAllocationError(
      "Multi-worker occurrences are disabled for this pilot",
      "UNSUPPORTED",
      { reasonCode: "PILOT_SINGLE_WORKER_ONLY" },
    );
  }

  await reclaimExpiredHolds(tx, shift.id);
  const worker = await loadWorkerProfileOrThrow(tx, input.workerProfileId);

  await assertWorkerEligibleForAllocation({
    tx,
    worker,
    organisationId: shift.organisationId,
    tasks: shift.tasks,
    startsAt: shift.startAt,
    endsAt: shift.endAt,
    requiredCredentialTypes,
  });

  const slot = input.staffingSlotId
    ? await tx.careStaffingSlot.findFirst({
        where: { id: input.staffingSlotId, careShiftId: shift.id },
      })
    : await ensurePrimaryStaffingSlot(tx, shift.id, input.slotIndex ?? 0);
  if (!slot) {
    throw new CareAllocationError("Staffing slot not found", "NOT_FOUND");
  }

  const occupying = await tx.careShiftReservation.findFirst({
    where: {
      staffingSlotId: slot.id,
      status: { in: ["held", "confirmed"] },
    },
  });
  if (occupying && occupying.workerProfileId !== worker.id) {
    throw new CareAllocationError(
      "Staffing slot already has an active reservation",
      "BUSINESS_CONFLICT",
      { reasonCode: "SLOT_OCCUPIED" },
    );
  }

  const status = input.hold ? "held" : "confirmed";
  let reservation;
  try {
    if (occupying && occupying.workerProfileId === worker.id) {
      reservation = await tx.careShiftReservation.update({
        where: { id: occupying.id },
        data: {
          status,
          holdExpiresAt: input.hold ? input.holdExpiresAt : null,
          shiftOfferId: input.shiftOfferId,
          evidenceStatus: input.evidenceStatus ?? "requires_review",
          revision: { increment: 1 },
          releasedAt: null,
          startsAt: shift.startAt,
          endsAt: shift.endAt,
          workerResourceKey: worker.workerResourceKey,
        },
      });
    } else {
      reservation = await tx.careShiftReservation.create({
        data: {
          careShiftId: shift.id,
          staffingSlotId: slot.id,
          workerProfileId: worker.id,
          workerResourceKey: worker.workerResourceKey,
          organisationId: shift.organisationId,
          startsAt: shift.startAt,
          endsAt: shift.endAt,
          status,
          holdExpiresAt: input.hold ? input.holdExpiresAt : null,
          shiftOfferId: input.shiftOfferId,
          approvalRefsJson: {
            actorUserId: input.actor.id,
            shiftOfferId: input.shiftOfferId ?? null,
          },
          evidenceStatus: input.evidenceStatus ?? "requires_review",
        },
      });
    }
  } catch (error) {
    if (isOverlapConstraintError(error)) {
      throw new CareAllocationError(
        "Worker already has an overlapping commitment",
        "BUSINESS_CONFLICT",
        { reasonCode: "WORKER_OVERLAP" },
      );
    }
    throw error;
  }

  await tx.careStaffingSlot.update({
    where: { id: slot.id },
    data: { status: input.hold ? "held" : "filled" },
  });

  const allRequiredFilled = await allRequiredStaffingSlotsFilled(tx, shift.id);

  const shiftPatch: Prisma.CareShiftUncheckedUpdateManyInput = {
    workerProfileId:
      slot.slotIndex === 0 ? worker.id : shift.workerProfileId,
  };
  if (!input.hold) {
    shiftPatch.workerAcceptanceStatus = input.workerAcceptance;
    if (
      markOccurrenceAssigned &&
      allRequiredFilled &&
      shift.status !== "checked_in"
    ) {
      shiftPatch.status = "worker_assigned";
    }
  }

  const updatedShift = await optimisticShiftUpdate(tx, shift, shiftPatch);

  if (!input.hold) {
    await invalidateOutstandingOffers(tx, shift.id, input.shiftOfferId);
  }

  return { reservationId: reservation.id, shift: updatedShift };
}

async function executeInTransaction(
  actor: CurrentUser,
  command: CareAllocationCommand,
  inputHash: string,
): Promise<CommandResult> {
  return prisma.$transaction(async (tx) => {
    // Unit tests mock prisma.$transaction with a bare tx object; include $queryRawUnsafe there.
    if (command.type === "accept_offer" || command.type === "decline_offer") {
      const offer = await tx.shiftOffer.findUnique({
        where: { id: command.offerId },
        include: {
          careShift: true,
          workerProfile: { select: { userId: true, id: true, active: true } },
        },
      });
      if (!offer) {
        throw new CareAllocationError("Shift offer not found", "NOT_FOUND");
      }

      await lockCareShiftForUpdate(tx, offer.careShiftId);
      const shift = await loadShiftOrThrow(tx, offer.careShiftId);

      const receipt = await findReceipt(tx, {
        organisationId: shift.organisationId,
        actorUserId: actor.id,
        action: command.type,
        idempotencyKey: command.idempotencyKey,
      });
      if (receipt) {
        if (receipt.inputHash !== inputHash) {
          throw new CareAllocationError(
            "Idempotency key reused with different input",
            "IDEMPOTENCY_CONFLICT",
          );
        }
        const result = receipt.resultJson as unknown as CommandResult;
        const historical =
          shift.status === "cancelled" ||
          shift.revision !== (result.shift?.revision ?? shift.revision);
        return { ...result, replayed: true, historical };
      }

      assertExpectedRevision(shift, command.expectedShiftRevision);
      await assertAllocationPermission({
        actor,
        action: command.type,
        shift,
        offerWorkerUserId: offer.workerProfile.userId,
      });

      if (offer.workerProfile.userId !== actor.id) {
        throw new CareAllocationError(
          "Worker may only respond to their own offers",
          "FORBIDDEN",
        );
      }
      if (shift.status === "cancelled") {
        throw new CareAllocationError(
          "Offer cannot revive a cancelled occurrence",
          "INVALID_STATE",
        );
      }
      if (offer.expiresAt <= new Date()) {
        throw new CareAllocationError("Offer has expired", "INVALID_STATE");
      }

      if (command.type === "decline_offer") {
        const declined = await tx.shiftOffer.updateMany({
          where: {
            id: offer.id,
            status: { in: ["awaiting_participant", "awaiting_worker"] },
          },
          data: { status: "declined", workerRespondedAt: new Date() },
        });
        if (declined.count !== 1) {
          throw new CareAllocationError(
            "Offer is no longer actionable",
            "INVALID_STATE",
          );
        }
        const result: CommandResult = {
          ok: true,
          action: "decline_offer",
          careShiftId: shift.id,
          offerId: offer.id,
        };
        await writeReceipt(tx, {
          organisationId: shift.organisationId,
          actorUserId: actor.id,
          action: command.type,
          idempotencyKey: command.idempotencyKey,
          inputHash,
          careShiftId: shift.id,
          resultStatus: "ok",
          resultJson: result,
        });
        await createAuditEvent({
          tx,
          actorUserId: actor.id,
          actorRole: actor.primaryRole,
          action: "care.shift_offer.worker_declined",
          entityType: "ShiftOffer",
          entityId: offer.id,
          organisationId: shift.organisationId,
          participantId: shift.participantId,
        });
        return result;
      }

      const materialHash = hashMaterialTerms({
        careShiftId: shift.id,
        organisationId: shift.organisationId,
        participantId: shift.participantId,
        workerProfileId: offer.workerProfileId,
        startAt: shift.startAt.toISOString(),
        endAt: shift.endAt.toISOString(),
        location: shift.location,
        tasks: shift.tasks,
        accessRequirementsSnapshot: shift.accessRequirementsSnapshot,
        staffingSlotIndex: 0,
        requiredStaffingSlots: shift.requiredStaffingSlots,
        revision: shift.revision,
      });
      if (offer.payloadHash !== materialHash) {
        throw new CareAllocationError(
          "Offer terms are stale relative to the current shift",
          "STALE_VERSION",
          { reasonCode: "STALE_OFFER_TERMS" },
        );
      }
      if (offer.status !== "awaiting_worker") {
        throw new CareAllocationError(
          "Offer is not awaiting worker acceptance",
          "INVALID_STATE",
        );
      }

      const claimed = await tx.shiftOffer.updateMany({
        where: { id: offer.id, status: "awaiting_worker" },
        data: { status: "accepted", workerRespondedAt: new Date() },
      });
      if (claimed.count !== 1) {
        throw new CareAllocationError(
          "Offer already used",
          "BUSINESS_CONFLICT",
          { reasonCode: "OFFER_ALREADY_USED" },
        );
      }

      const confirmed = await confirmReservationInTx({
        tx,
        actor,
        shift,
        workerProfileId: offer.workerProfileId,
        slotIndex: 0,
        shiftOfferId: offer.id,
        evidenceStatus: "worker_accepted",
        workerAcceptance: "accepted",
        requiredCredentialTypes: [],
      });

      const result: CommandResult = {
        ok: true,
        action: "accept_offer",
        careShiftId: shift.id,
        offerId: offer.id,
        reservationId: confirmed.reservationId,
        shift: confirmed.shift,
      };
      await writeReceipt(tx, {
        organisationId: shift.organisationId,
        actorUserId: actor.id,
        action: command.type,
        idempotencyKey: command.idempotencyKey,
        inputHash,
        careShiftId: shift.id,
        resultStatus: "ok",
        resultJson: result,
      });
      await createAuditEvent({
        tx,
        actorUserId: actor.id,
        actorRole: actor.primaryRole,
        action: "care.shift_offer.worker_accepted",
        entityType: "ShiftOffer",
        entityId: offer.id,
        organisationId: shift.organisationId,
        participantId: shift.participantId,
        metadata: {
          careShiftId: shift.id,
          reservationId: confirmed.reservationId,
        },
      });
      await enqueueAllocationEvent(tx, {
        organisationId: shift.organisationId,
        participantId: shift.participantId,
        careShiftId: shift.id,
        eventType: "care.allocation.confirmed",
        missionId: shift.missionId,
        payload: {
          reservationId: confirmed.reservationId,
          offerId: offer.id,
          via: "accept_offer",
        },
      });
      return result;
    }

    await lockCareShiftForUpdate(tx, command.careShiftId);
    const shift = await loadShiftOrThrow(tx, command.careShiftId);

    const receipt = await findReceipt(tx, {
      organisationId: shift.organisationId,
      actorUserId: actor.id,
      action: command.type,
      idempotencyKey: command.idempotencyKey,
    });
    if (receipt) {
      if (receipt.inputHash !== inputHash) {
        throw new CareAllocationError(
          "Idempotency key reused with different input",
          "IDEMPOTENCY_CONFLICT",
        );
      }
      const result = receipt.resultJson as unknown as CommandResult;
      const historical =
        shift.status === "cancelled" &&
        (command.type === "confirm_allocation" ||
          command.type === "propose_allocation");
      return {
        ...result,
        replayed: true,
        historical,
        message: historical
          ? "Historical command replay; shift is no longer in the recorded state"
          : result.message,
      };
    }

    assertExpectedRevision(shift, command.expectedShiftRevision);
    await assertAllocationPermission({
      actor,
      action: command.type,
      shift,
    });

    switch (command.type) {
      case "propose_allocation": {
        const confirmed = await confirmReservationInTx({
          tx,
          actor,
          shift,
          workerProfileId: command.workerProfileId,
          staffingSlotId: command.staffingSlotId,
          slotIndex: command.slotIndex,
          hold: true,
          holdExpiresAt: command.holdExpiresAt,
          evidenceStatus: "proposed",
          workerAcceptance: "pending",
          requiredCredentialTypes: command.requiredCredentialTypes,
        });
        const result: CommandResult = {
          ok: true,
          action: command.type,
          careShiftId: shift.id,
          reservationId: confirmed.reservationId,
          shift: confirmed.shift,
        };
        await writeReceipt(tx, {
          organisationId: shift.organisationId,
          actorUserId: actor.id,
          action: command.type,
          idempotencyKey: command.idempotencyKey,
          inputHash,
          careShiftId: shift.id,
          resultStatus: "ok",
          resultJson: result,
        });
        await createAuditEvent({
          tx,
          actorUserId: actor.id,
          actorRole: actor.primaryRole,
          action: "care.allocation.proposed",
          entityType: "CareShift",
          entityId: shift.id,
          organisationId: shift.organisationId,
          participantId: shift.participantId,
          metadata: { reservationId: confirmed.reservationId },
        });
        return result;
      }
      case "confirm_allocation": {
        let workerAcceptance: "pending" | "accepted" = "pending";
        if (command.shiftOfferId) {
          const linkedOffer = await tx.shiftOffer.findUnique({
            where: { id: command.shiftOfferId },
            select: { status: true },
          });
          if (linkedOffer?.status === "accepted") {
            workerAcceptance = "accepted";
          }
        }

        const confirmed = await confirmReservationInTx({
          tx,
          actor,
          shift,
          workerProfileId: command.workerProfileId,
          staffingSlotId: command.staffingSlotId,
          slotIndex: command.slotIndex,
          shiftOfferId: command.shiftOfferId,
          evidenceStatus: "provider_confirmed",
          workerAcceptance,
          requiredCredentialTypes: command.requiredCredentialTypes,
        });

        if (command.careBookingId || shift.careBookingId) {
          const careBookingId = command.careBookingId ?? shift.careBookingId!;
          await tx.careBookingWorker.upsert({
            where: {
              careBookingId_workerProfileId: {
                careBookingId,
                workerProfileId: command.workerProfileId,
              },
            },
            create: {
              careBookingId,
              workerProfileId: command.workerProfileId,
              assignedById: actor.id,
              active: true,
            },
            update: { active: true, assignedById: actor.id },
          });
          await tx.careRosterAssignment.create({
            data: {
              careBookingId,
              organisationId: shift.organisationId,
              workerProfileId: command.workerProfileId,
              participantId: shift.participantId,
              scheduledDate: shift.startAt,
              notes: "Confirmed via care allocation command",
            },
          });
        }

        const result: CommandResult = {
          ok: true,
          action: command.type,
          careShiftId: shift.id,
          reservationId: confirmed.reservationId,
          shift: confirmed.shift,
        };
        await writeReceipt(tx, {
          organisationId: shift.organisationId,
          actorUserId: actor.id,
          action: command.type,
          idempotencyKey: command.idempotencyKey,
          inputHash,
          careShiftId: shift.id,
          resultStatus: "ok",
          resultJson: result,
        });
        await createAuditEvent({
          tx,
          actorUserId: actor.id,
          actorRole: actor.primaryRole,
          action: "care.allocation.confirmed",
          entityType: "CareShift",
          entityId: shift.id,
          organisationId: shift.organisationId,
          participantId: shift.participantId,
          metadata: {
            reservationId: confirmed.reservationId,
            workerProfileId: command.workerProfileId,
            reason: command.reason ?? null,
          },
        });
        await enqueueAllocationEvent(tx, {
          organisationId: shift.organisationId,
          participantId: shift.participantId,
          careShiftId: shift.id,
          eventType: "care.allocation.confirmed",
          missionId: shift.missionId,
          payload: {
            reservationId: confirmed.reservationId,
            via: "confirm_allocation",
          },
        });
        return result;
      }
      case "amend_shift": {
        if (AMEND_FORBIDDEN_STATUSES.has(shift.status)) {
          throw new CareAllocationError(
            "Cannot amend shift in current status",
            "INVALID_STATE",
            { status: shift.status },
          );
        }
        const startAt = command.startAt ?? shift.startAt;
        const endAt = command.endAt ?? shift.endAt;
        if (!(endAt > startAt)) {
          throw new CareAllocationError(
            "endAt must be after startAt",
            "VALIDATION",
          );
        }
        const updated = await optimisticShiftUpdate(tx, shift, {
          startAt,
          endAt,
          location: command.location ?? shift.location,
          tasks:
            command.tasks !== undefined
              ? (command.tasks as Prisma.InputJsonValue)
              : (shift.tasks as Prisma.InputJsonValue),
          accessRequirementsSnapshot:
            command.accessRequirementsSnapshot !== undefined
              ? (command.accessRequirementsSnapshot as Prisma.InputJsonValue)
              : (shift.accessRequirementsSnapshot as Prisma.InputJsonValue),
          workerAcceptanceStatus: "pending",
          participantApprovalStatus: "pending",
        });
        await invalidateOutstandingOffers(tx, shift.id);
        await tx.careShiftReservation.updateMany({
          where: {
            careShiftId: shift.id,
            status: { in: ["held", "confirmed"] },
          },
          data: {
            startsAt: startAt,
            endsAt: endAt,
            evidenceStatus: "requires_review",
            revision: { increment: 1 },
          },
        });
        const exception = await openSchedulingException(tx, {
          careShiftId: shift.id,
          organisationId: shift.organisationId,
          participantId: shift.participantId,
          reasonCode: "MATERIAL_TERMS_CHANGED",
          urgency: "high",
          nextAction: "Re-confirm worker and participant approvals",
          evidence: { reason: command.reason },
          ownerUserId: actor.id,
        });
        const result: CommandResult = {
          ok: true,
          action: command.type,
          careShiftId: shift.id,
          shift: updated,
          exceptionId: exception.id,
          message: "Material amendment recorded; approvals require review",
        };
        await writeReceipt(tx, {
          organisationId: shift.organisationId,
          actorUserId: actor.id,
          action: command.type,
          idempotencyKey: command.idempotencyKey,
          inputHash,
          careShiftId: shift.id,
          resultStatus: "ok",
          resultJson: result,
        });
        await createAuditEvent({
          tx,
          actorUserId: actor.id,
          actorRole: actor.primaryRole,
          action: "care.allocation.amended",
          entityType: "CareShift",
          entityId: shift.id,
          organisationId: shift.organisationId,
          participantId: shift.participantId,
          metadata: { reason: command.reason, exceptionId: exception.id },
        });
        return result;
      }
      case "cancel_assignment": {
        if (shift.status === "cancelled") {
          throw new CareAllocationError(
            "Occurrence already cancelled",
            "INVALID_STATE",
          );
        }

        const toRelease = await resolveReservationToRelease(
          tx,
          shift,
          command.reservationId,
        );
        const releasedWorkerId = toRelease.workerProfileId;
        const wasPrimaryWorker =
          shift.workerProfileId === releasedWorkerId ||
          toRelease.staffingSlot.slotIndex === 0;

        await tx.careShiftReservation.update({
          where: { id: toRelease.id },
          data: { status: "cancelled", releasedAt: new Date() },
        });
        await tx.careStaffingSlot.update({
          where: { id: toRelease.staffingSlotId },
          data: { status: "required" },
        });

        const remainingConfirmed = await tx.careShiftReservation.findMany({
          where: { careShiftId: shift.id, status: "confirmed" },
          include: { staffingSlot: true },
        });

        const shiftPatch: Prisma.CareShiftUncheckedUpdateManyInput = {};
        if (remainingConfirmed.length === 0) {
          shiftPatch.workerProfileId = null;
          if (shift.status === "worker_assigned") {
            shiftPatch.status = "scheduled";
          }
        } else if (wasPrimaryWorker) {
          const primaryRemaining = remainingConfirmed.find(
            (row) => row.staffingSlot.slotIndex === 0,
          );
          shiftPatch.workerProfileId =
            primaryRemaining?.workerProfileId ??
            remainingConfirmed[0]?.workerProfileId ??
            null;
        }

        const updated =
          Object.keys(shiftPatch).length > 0
            ? await optimisticShiftUpdate(tx, shift, shiftPatch)
            : shift;

        const exception = await openSchedulingException(tx, {
          careShiftId: shift.id,
          organisationId: shift.organisationId,
          participantId: shift.participantId,
          reasonCode: "ASSIGNMENT_CANCELLED",
          urgency: "urgent",
          nextAction: "Open owned recovery workflow; do not auto-substitute",
          evidence: {
            reason: command.reason,
            reservationId: toRelease.id,
            staffingDeficit: true,
            transportAutoCancelled: false,
          },
          ownerUserId: actor.id,
          deadlineAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
        });

        const result: CommandResult = {
          ok: true,
          action: command.type,
          careShiftId: shift.id,
          shift: updated,
          exceptionId: exception.id,
          message:
            "Assignment released. Connected Transport is not auto-cancelled.",
        };
        await writeReceipt(tx, {
          organisationId: shift.organisationId,
          actorUserId: actor.id,
          action: command.type,
          idempotencyKey: command.idempotencyKey,
          inputHash,
          careShiftId: shift.id,
          resultStatus: "ok",
          resultJson: result,
        });
        await createAuditEvent({
          tx,
          actorUserId: actor.id,
          actorRole: actor.primaryRole,
          action: "care_shift.assignment_cancelled",
          entityType: "CareShift",
          entityId: shift.id,
          organisationId: shift.organisationId,
          participantId: shift.participantId,
          metadata: {
            reservationId: toRelease.id,
            exceptionId: exception.id,
            transportAutoCancelled: false,
            recoveryRequired: true,
          },
        });
        await enqueueAllocationEvent(tx, {
          organisationId: shift.organisationId,
          participantId: shift.participantId,
          careShiftId: shift.id,
          eventType: "care.allocation.assignment_cancelled",
          missionId: shift.missionId,
          payload: {
            exceptionId: exception.id,
            reservationId: toRelease.id,
          },
        });
        return result;
      }
      case "cancel_occurrence": {
        if (shift.status === "cancelled") {
          throw new CareAllocationError(
            "Occurrence already cancelled",
            "INVALID_STATE",
          );
        }
        const cancellation = await tx.careShiftCancellation.create({
          data: {
            careShiftId: shift.id,
            reason: command.reason,
            cancelledById: actor.id,
          },
        });
        await tx.careShiftReservation.updateMany({
          where: {
            careShiftId: shift.id,
            status: { in: ["held", "confirmed"] },
          },
          data: { status: "cancelled", releasedAt: new Date() },
        });
        await invalidateOutstandingOffers(tx, shift.id);
        const updated = await optimisticShiftUpdate(tx, shift, {
          status: "cancelled",
          workerProfileId: null,
        });
        await tx.careStaffingSlot.updateMany({
          where: { careShiftId: shift.id },
          data: { status: "cancelled" },
        });
        const exception = await openSchedulingException(tx, {
          careShiftId: shift.id,
          organisationId: shift.organisationId,
          participantId: shift.participantId,
          reasonCode: "OCCURRENCE_CANCELLED",
          urgency: "urgent",
          nextAction: "Open owned recovery workflow; do not auto-substitute",
          evidence: {
            reason: command.reason,
            cancellationId: cancellation.id,
            transportAutoCancelled: false,
          },
          ownerUserId: actor.id,
          deadlineAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
        });
        const result: CommandResult = {
          ok: true,
          action: command.type,
          careShiftId: shift.id,
          shift: updated,
          exceptionId: exception.id,
          message:
            "Cancellation recorded. Connected Transport is not auto-cancelled.",
        };
        await writeReceipt(tx, {
          organisationId: shift.organisationId,
          actorUserId: actor.id,
          action: command.type,
          idempotencyKey: command.idempotencyKey,
          inputHash,
          careShiftId: shift.id,
          resultStatus: "ok",
          resultJson: result,
        });
        await createAuditEvent({
          tx,
          actorUserId: actor.id,
          actorRole: actor.primaryRole,
          action: "care_shift.cancelled",
          entityType: "CareShift",
          entityId: shift.id,
          organisationId: shift.organisationId,
          participantId: shift.participantId,
          metadata: {
            cancellationId: cancellation.id,
            exceptionId: exception.id,
            transportAutoCancelled: false,
            recoveryRequired: true,
          },
        });
        await enqueueAllocationEvent(tx, {
          organisationId: shift.organisationId,
          participantId: shift.participantId,
          careShiftId: shift.id,
          eventType: "care.allocation.cancelled",
          missionId: shift.missionId,
          payload: {
            exceptionId: exception.id,
            cancellationId: cancellation.id,
          },
        });
        return result;
      }
      case "record_worker_notes": {
        const updated = await tx.careShift.update({
          where: { id: shift.id },
          data: { workerNotes: command.workerNotes },
        });
        const result: CommandResult = {
          ok: true,
          action: command.type,
          careShiftId: shift.id,
          shift: updated,
        };
        await writeReceipt(tx, {
          organisationId: shift.organisationId,
          actorUserId: actor.id,
          action: command.type,
          idempotencyKey: command.idempotencyKey,
          inputHash,
          careShiftId: shift.id,
          resultStatus: "ok",
          resultJson: result,
        });
        await createAuditEvent({
          tx,
          actorUserId: actor.id,
          actorRole: actor.primaryRole,
          action: "care.shift.worker_notes_recorded",
          entityType: "CareShift",
          entityId: shift.id,
          organisationId: shift.organisationId,
          participantId: shift.participantId,
        });
        return result;
      }
      case "record_attendance": {
        if (shift.status === "cancelled") {
          const exception = await openSchedulingException(tx, {
            careShiftId: shift.id,
            organisationId: shift.organisationId,
            participantId: shift.participantId,
            reasonCode: "OFFLINE_ATTENDANCE_AFTER_CANCEL",
            urgency: "high",
            nextAction: "Review offline attendance recorded after cancellation",
            evidence: {
              attendanceAction: command.attendanceAction,
              deviceRecordedAt: command.deviceRecordedAt?.toISOString() ?? null,
            },
            ownerUserId: actor.id,
          });
          const result: CommandResult = {
            ok: true,
            action: command.type,
            careShiftId: shift.id,
            exceptionId: exception.id,
            message:
              "Attendance sent to review (occurrence was cancelled); exception opened for coordinator follow-up",
          };
          await writeReceipt(tx, {
            organisationId: shift.organisationId,
            actorUserId: actor.id,
            action: command.type,
            idempotencyKey: command.idempotencyKey,
            inputHash,
            careShiftId: shift.id,
            resultStatus: "ok",
            resultJson: result,
          });
          return result;
        }

        const confirmedReservation = await tx.careShiftReservation.findFirst({
          where: {
            careShiftId: shift.id,
            status: "confirmed",
            ...(actor.primaryRole === "support_worker"
              ? { workerProfile: { userId: actor.id } }
              : {}),
          },
          select: { id: true },
        });
        if (!confirmedReservation) {
          throw new CareAllocationError(
            actor.primaryRole === "support_worker"
              ? "Worker has no confirmed reservation for this occurrence"
              : "Cannot record attendance without a confirmed worker reservation",
            "INVALID_STATE",
          );
        }

        const serverReceiptAt = new Date();
        if (command.attendanceAction === "check_in") {
          if (!ASSIGNABLE_FOR_CHECK_IN.has(shift.status)) {
            throw new CareAllocationError(
              "Check-in is not allowed in the current shift status",
              "INVALID_STATE",
              { status: shift.status },
            );
          }
          const updated = await optimisticShiftUpdate(tx, shift, {
            status: "checked_in",
            checkInTime: command.deviceRecordedAt ?? serverReceiptAt,
            checkInLatPlaceholder: command.latPlaceholder,
            checkInLngPlaceholder: command.lngPlaceholder,
          });
          const result: CommandResult = {
            ok: true,
            action: command.type,
            careShiftId: shift.id,
            shift: updated,
            message: command.deviceRecordedAt
              ? "Offline check-in accepted pending review of device vs server time"
              : undefined,
          };
          await writeReceipt(tx, {
            organisationId: shift.organisationId,
            actorUserId: actor.id,
            action: command.type,
            idempotencyKey: command.idempotencyKey,
            inputHash,
            careShiftId: shift.id,
            resultStatus: "ok",
            resultJson: result,
          });
          await createAuditEvent({
            tx,
            actorUserId: actor.id,
            actorRole: actor.primaryRole,
            action: "care_shift.check_in",
            entityType: "CareShift",
            entityId: shift.id,
            organisationId: shift.organisationId,
            participantId: shift.participantId,
            metadata: {
              deviceRecordedAt: command.deviceRecordedAt?.toISOString() ?? null,
              serverReceiptAt: serverReceiptAt.toISOString(),
            },
          });
          return result;
        }

        if (shift.status !== "checked_in") {
          throw new CareAllocationError(
            "Check-out requires an active check-in",
            "INVALID_STATE",
            { status: shift.status },
          );
        }
        const updated = await optimisticShiftUpdate(tx, shift, {
          status: "awaiting_participant_approval",
          checkOutTime: command.deviceRecordedAt ?? serverReceiptAt,
        });
        const result: CommandResult = {
          ok: true,
          action: command.type,
          careShiftId: shift.id,
          shift: updated,
        };
        await writeReceipt(tx, {
          organisationId: shift.organisationId,
          actorUserId: actor.id,
          action: command.type,
          idempotencyKey: command.idempotencyKey,
          inputHash,
          careShiftId: shift.id,
          resultStatus: "ok",
          resultJson: result,
        });
        await createAuditEvent({
          tx,
          actorUserId: actor.id,
          actorRole: actor.primaryRole,
          action: "care_shift.check_out",
          entityType: "CareShift",
          entityId: shift.id,
          organisationId: shift.organisationId,
          participantId: shift.participantId,
          metadata: {
            deviceRecordedAt: command.deviceRecordedAt?.toISOString() ?? null,
            serverReceiptAt: serverReceiptAt.toISOString(),
          },
        });
        return result;
      }
      case "request_swap": {
        const exception = await openSchedulingException(tx, {
          careShiftId: shift.id,
          organisationId: shift.organisationId,
          participantId: shift.participantId,
          reasonCode: "SWAP_REQUESTED",
          urgency: "high",
          nextAction: "Provider review and approve/decline swap",
          evidence: {
            proposedWorkerProfileId: command.proposedWorkerProfileId,
            reason: command.reason,
          },
          ownerUserId: actor.id,
        });
        const result: CommandResult = {
          ok: true,
          action: command.type,
          careShiftId: shift.id,
          exceptionId: exception.id,
        };
        await writeReceipt(tx, {
          organisationId: shift.organisationId,
          actorUserId: actor.id,
          action: command.type,
          idempotencyKey: command.idempotencyKey,
          inputHash,
          careShiftId: shift.id,
          resultStatus: "ok",
          resultJson: result,
        });
        return result;
      }
      case "approve_swap": {
        throw new CareAllocationError(
          "Swap approval requires an explicit review workflow; use confirm_allocation after review",
          "UNSUPPORTED",
          { exceptionId: command.exceptionId },
        );
      }
      default: {
        const _exhaustive: never = command;
        throw new CareAllocationError(
          `Unhandled command ${(_exhaustive as { type: string }).type}`,
          "UNSUPPORTED",
        );
      }
    }
  });
}

/**
 * Authoritative Care allocation / shift-lifecycle command entry point.
 */
export async function executeCareAllocationCommand(
  actor: CurrentUser,
  rawCommand: unknown,
): Promise<CommandResult> {
  const parsed = careAllocationCommandSchema.safeParse(rawCommand);
  if (!parsed.success) {
    throw new CareAllocationError("Invalid allocation command", "VALIDATION", {
      issues: parsed.error.issues,
    });
  }
  assertCareAllocationMutationsEnabled();
  const command = parsed.data;
  const inputHash = hashCommandInput(command);

  let attempt = 0;
  while (true) {
    attempt += 1;
    try {
      return await executeInTransaction(actor, command, inputHash);
    } catch (error) {
      if (error instanceof CareAllocationError) throw error;
      if (isOverlapConstraintError(error)) {
        throw new CareAllocationError(
          "Worker already has an overlapping commitment",
          "BUSINESS_CONFLICT",
          { reasonCode: "WORKER_OVERLAP" },
        );
      }
      if (isTransientPrismaError(error) && attempt < MAX_TX_RETRIES) {
        continue;
      }
      throw error;
    }
  }
}

export async function executeParticipantOfferConfirm(input: {
  actor: CurrentUser;
  offerId: string;
  idempotencyKey: string;
}) {
  const offer = await prisma.shiftOffer.findUnique({
    where: { id: input.offerId },
  });
  if (!offer) {
    throw new CareAllocationError("Shift offer not found", "NOT_FOUND");
  }
  await assertParticipantDecisionPermission({
    actor: input.actor,
    participantId: offer.participantId,
  });

  return prisma.$transaction(async (tx) => {
    const inputHash = hashCommandInput({
      type: "participant_confirm_offer",
      offerId: input.offerId,
      idempotencyKey: input.idempotencyKey,
    });
    const receipt = await findReceipt(tx, {
      organisationId: (
        await tx.careShift.findUniqueOrThrow({
          where: { id: offer.careShiftId },
          select: { organisationId: true },
        })
      ).organisationId,
      actorUserId: input.actor.id,
      action: "participant_confirm_offer",
      idempotencyKey: input.idempotencyKey,
    });
    if (receipt) {
      if (receipt.inputHash !== inputHash) {
        throw new CareAllocationError(
          "Idempotency key reused with different input",
          "IDEMPOTENCY_CONFLICT",
        );
      }
      return { ok: true as const, replayed: true, offerId: input.offerId };
    }

    const shift = await tx.careShift.findUniqueOrThrow({
      where: { id: offer.careShiftId },
    });
    if (shift.status === "cancelled") {
      throw new CareAllocationError(
        "Cannot confirm offer for cancelled occurrence",
        "INVALID_STATE",
      );
    }
    const updated = await tx.shiftOffer.updateMany({
      where: {
        id: input.offerId,
        participantId: offer.participantId,
        status: "awaiting_participant",
        expiresAt: { gt: new Date() },
      },
      data: {
        status: "awaiting_worker",
        participantConfirmedAt: new Date(),
      },
    });
    if (updated.count !== 1) {
      throw new CareAllocationError(
        "Offer confirmation invalid",
        "INVALID_STATE",
      );
    }
    await writeReceipt(tx, {
      organisationId: shift.organisationId,
      actorUserId: input.actor.id,
      action: "participant_confirm_offer",
      idempotencyKey: input.idempotencyKey,
      inputHash,
      careShiftId: shift.id,
      resultStatus: "ok",
      resultJson: {
        ok: true,
        action: "accept_offer",
        careShiftId: shift.id,
        offerId: input.offerId,
      },
    });
    await createAuditEvent({
      tx,
      actorUserId: input.actor.id,
      action: "care.shift_offer.participant_confirmed",
      entityType: "ShiftOffer",
      entityId: input.offerId,
      participantId: offer.participantId,
      organisationId: shift.organisationId,
    });
    return { ok: true as const, offerId: input.offerId };
  });
}

/** Exported for offer creation material-hash alignment. */
export { hashMaterialTerms };