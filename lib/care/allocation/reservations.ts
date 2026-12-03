import type { CareReservationStatus, Prisma } from "@prisma/client";

import { CareAllocationError } from "@/lib/care/allocation/errors";
import { resolveWorkerResourceKey } from "@/lib/care/allocation/worker-identity";

export const OCCUPYING_RESERVATION_STATUSES: CareReservationStatus[] = [
  "held",
  "confirmed",
];

export async function ensurePrimaryStaffingSlot(
  tx: Prisma.TransactionClient,
  careShiftId: string,
  slotIndex = 0,
) {
  return tx.careStaffingSlot.upsert({
    where: {
      careShiftId_slotIndex: { careShiftId, slotIndex },
    },
    create: {
      careShiftId,
      slotIndex,
      role: slotIndex === 0 ? "primary_support_worker" : "support_worker",
      required: true,
      status: "required",
    },
    update: {},
  });
}

export async function reclaimExpiredHolds(
  tx: Prisma.TransactionClient,
  careShiftId: string,
  now = new Date(),
) {
  const expired = await tx.careShiftReservation.findMany({
    where: {
      careShiftId,
      status: "held",
      holdExpiresAt: { lte: now },
    },
    select: { id: true, staffingSlotId: true },
  });
  if (expired.length === 0) return [];

  await tx.careShiftReservation.updateMany({
    where: { id: { in: expired.map((r) => r.id) } },
    data: { status: "expired", releasedAt: now },
  });

  for (const row of expired) {
    const stillActive = await tx.careShiftReservation.count({
      where: {
        staffingSlotId: row.staffingSlotId,
        status: { in: OCCUPYING_RESERVATION_STATUSES },
      },
    });
    if (stillActive === 0) {
      await tx.careStaffingSlot.update({
        where: { id: row.staffingSlotId },
        data: { status: "required" },
      });
    }
  }
  return expired;
}

export async function assertNoUnavailabilityConflict(input: {
  tx: Prisma.TransactionClient;
  workerProfileId: string;
  startsAt: Date;
  endsAt: Date;
}) {
  const block = await input.tx.workerUnavailabilityBlock.findFirst({
    where: {
      workerProfileId: input.workerProfileId,
      active: true,
      startsAt: { lt: input.endsAt },
      endsAt: { gt: input.startsAt },
    },
    select: { id: true },
  });
  if (block) {
    throw new CareAllocationError(
      "Worker has an approved unavailability overlapping this occurrence",
      "BUSINESS_CONFLICT",
      { reasonCode: "WORKER_UNAVAILABLE" },
    );
  }
}

export async function loadWorkerProfileOrThrow(
  tx: Prisma.TransactionClient,
  workerProfileId: string,
) {
  const profile = await tx.workerProfile.findUnique({
    where: { id: workerProfileId },
    select: {
      id: true,
      userId: true,
      organisationId: true,
      active: true,
      displayName: true,
      verificationStatus: true,
      workerScreeningStatus: true,
      highIntensityCompetencyVerified: true,
    },
  });
  if (!profile || !profile.active) {
    throw new CareAllocationError("Worker profile not found", "NOT_FOUND");
  }
  return {
    ...profile,
    workerResourceKey: resolveWorkerResourceKey(profile),
  };
}

/** Row-lock the shift so competing lifecycle commands serialize. */
export async function lockCareShiftForUpdate(
  tx: Prisma.TransactionClient,
  careShiftId: string,
): Promise<void> {
  await tx.$queryRawUnsafe(
    `SELECT id FROM "CareShift" WHERE id = $1 FOR UPDATE`,
    careShiftId,
  );
}

export function isTransientPrismaError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: string }).code;
  return (
    code === "P2034" || // transaction conflict / write conflict
    code === "P2028" || // transaction API error / timeout
    code === "40001" // serialization failure
  );
}

export function isOverlapConstraintError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error && "message" in error
        ? String((error as { message: unknown }).message)
        : String(error);
  return (
    message.includes("care_shift_reservations_no_overlap") ||
    message.includes("care_shift_reservations_active_slot_uidx")
  );
}
