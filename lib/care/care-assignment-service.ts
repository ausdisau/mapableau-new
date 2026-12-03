import type { CurrentUser } from "@/lib/auth/current-user";
import { assertProviderOrgAccess } from "@/lib/care/access-control";
import {
  CareAllocationError,
  executeCareAllocationCommand,
} from "@/lib/care/allocation";
import {
  recordCareBookingEvent,
  updateCareBookingStatus,
} from "@/lib/care/care-booking-service";
import { createCareShiftFromRequest } from "@/lib/care/care-shift-service";
import {
  assertWorkerEligibleForBooking,
  loadWorkerForEligibility,
} from "@/lib/care/worker-eligibility";
import { prisma } from "@/lib/prisma";

/**
 * Provider manual assignment — routes through the authoritative allocation command.
 * Requires an explicit careShiftId when multiple occurrences exist for the booking.
 */
export async function assignWorkerToCareBooking(params: {
  careBookingId: string;
  workerProfileId: string;
  actorUser: CurrentUser;
  startAt?: Date;
  endAt?: Date;
  careShiftId?: string;
  idempotencyKey: string;
  expectedShiftRevision?: number;
  requiredCredentialTypes?: string[];
}) {
  const booking = await prisma.careBooking.findUnique({
    where: { id: params.careBookingId },
    include: { careRequest: true, shifts: { orderBy: { startAt: "asc" } } },
  });
  if (!booking) throw new Error("NOT_FOUND");
  await assertProviderOrgAccess(params.actorUser, booking.organisationId);

  const worker = await loadWorkerForEligibility(params.workerProfileId);
  assertWorkerEligibleForBooking(worker, {
    organisationId: booking.organisationId,
    tasks: booking.tasks,
  });

  let shift =
    (params.careShiftId
      ? booking.shifts.find((s) => s.id === params.careShiftId)
      : undefined) ?? null;

  if (!shift && params.careShiftId) {
    throw new CareAllocationError(
      "Care shift not found for booking",
      "NOT_FOUND",
    );
  }

  if (!shift) {
    if (booking.shifts.length > 1) {
      throw new CareAllocationError(
        "Multiple occurrences exist; provide careShiftId for the exact occurrence",
        "VALIDATION",
      );
    }
    shift = booking.shifts[0] ?? null;
  }

  if (!shift) {
    const startAt =
      params.startAt ?? booking.scheduledStartAt ?? new Date();
    const endAt =
      params.endAt ??
      booking.scheduledEndAt ??
      new Date(startAt.getTime() + 2 * 60 * 60 * 1000);
    shift = await createCareShiftFromRequest({
      careRequestId: booking.careRequestId,
      careBookingId: booking.id,
      organisationId: booking.organisationId,
      startAt,
      endAt,
      location: booking.location ?? undefined,
      createdById: params.actorUser.id,
    });
  }

  const result = await executeCareAllocationCommand(params.actorUser, {
    type: "confirm_allocation",
    careShiftId: shift.id,
    workerProfileId: params.workerProfileId,
    careBookingId: booking.id,
    expectedShiftRevision: params.expectedShiftRevision,
    idempotencyKey: params.idempotencyKey,
    requiredCredentialTypes: params.requiredCredentialTypes ?? [],
    reason: "Manual provider assignment",
  });

  await prisma.careRequest.update({
    where: { id: booking.careRequestId },
    data: {
      assignedWorkerProfileId: params.workerProfileId,
      status: "matched",
    },
  });

  await updateCareBookingStatus(
    booking.id,
    "worker_assigned",
    params.actorUser.id,
    "Worker assigned to booking",
  );

  await recordCareBookingEvent({
    careBookingId: booking.id,
    eventType: "worker_assigned",
    title: `Worker ${worker.displayName} assigned`,
    actorUserId: params.actorUser.id,
    metadata: {
      workerProfileId: params.workerProfileId,
      reservationId: result.reservationId,
    },
  });

  return {
    booking,
    shift: result.shift ?? shift,
    worker,
    reservationId: result.reservationId,
  };
}
