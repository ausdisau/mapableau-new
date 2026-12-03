import { randomUUID } from "crypto";

import { createAuditEvent } from "@/lib/audit/audit-event-service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { recordBookingTimelineEvent } from "@/lib/bookings/timeline-service";
import { syncCalendarForCareShift } from "@/lib/calendar/calendar-service";
import {
  CareAllocationError,
  executeCareAllocationCommand,
} from "@/lib/care/allocation";
import { prisma } from "@/lib/prisma";

export async function createCareShiftFromRequest(params: {
  careRequestId: string;
  organisationId: string;
  startAt: Date;
  endAt: Date;
  location?: string;
  workerProfileId?: string;
  careBookingId?: string;
  createdById: string;
  recurringScheduleId?: string;
  occurrenceDate?: Date;
  requiredStaffingSlots?: number;
}) {
  const request = await prisma.careRequest.findUnique({
    where: { id: params.careRequestId },
  });
  if (!request) throw new Error("NOT_FOUND");

  // Recurring occurrences must not attach the umbrella Booking FK (unique on CareShift.bookingId).
  const bookingId = params.recurringScheduleId
    ? null
    : (request.bookingId ?? null);

  // Worker commitments must go through allocation commands — never invent a
  // worker_assigned row without a CareShiftReservation.
  if (params.workerProfileId) {
    throw new CareAllocationError(
      "createCareShiftFromRequest no longer accepts workerProfileId; allocate via confirm_allocation after create",
      "VALIDATION",
      { reasonCode: "DIRECT_ASSIGNMENT_DISABLED" },
    );
  }

  const shift = await prisma.careShift.create({
    data: {
      careRequestId: params.careRequestId,
      careBookingId: params.careBookingId,
      bookingId,
      participantId: request.participantId,
      organisationId: params.organisationId,
      workerProfileId: null,
      startAt: params.startAt,
      endAt: params.endAt,
      location: params.location ?? request.address,
      tasks: request.tasks ?? [],
      accessRequirementsSnapshot: request.accessRequirementsSummary
        ? { summary: request.accessRequirementsSummary }
        : {},
      status: "scheduled",
      workerAcceptanceStatus: "pending",
      recurringScheduleId: params.recurringScheduleId,
      occurrenceDate: params.occurrenceDate,
      requiredStaffingSlots: params.requiredStaffingSlots ?? 1,
      revision: 1,
      staffingSlots: {
        create: Array.from(
          { length: params.requiredStaffingSlots ?? 1 },
          (_, slotIndex) => ({
            slotIndex,
            role:
              slotIndex === 0 ? "primary_support_worker" : "support_worker",
            required: true,
            status: "required",
          }),
        ),
      },
    },
  });

  await syncCalendarForCareShift(shift, params.createdById);
  await createAuditEvent({
    actorUserId: params.createdById,
    action: "care_shift.created",
    entityType: "CareShift",
    entityId: shift.id,
    participantId: shift.participantId,
  });

  return shift;
}

export async function careShiftCheckIn(
  shiftId: string,
  actor: CurrentUser | string,
  options?: {
    idempotencyKey?: string;
    deviceRecordedAt?: Date;
    latPlaceholder?: number;
    lngPlaceholder?: number;
  },
) {
  const currentUser: CurrentUser =
    typeof actor === "string"
      ? {
          id: actor,
          email: "",
          name: "",
          phone: null,
          timezone: "Australia/Sydney",
          locale: "en-AU",
          primaryRole: "support_worker",
          roles: ["support_worker"],
        }
      : actor;

  const result = await executeCareAllocationCommand(currentUser, {
    type: "record_attendance",
    careShiftId: shiftId,
    attendanceAction: "check_in",
    deviceRecordedAt: options?.deviceRecordedAt,
    latPlaceholder: options?.latPlaceholder,
    lngPlaceholder: options?.lngPlaceholder,
    idempotencyKey: options?.idempotencyKey ?? randomUUID(),
  });
  if (!result.shift) {
    throw new CareAllocationError("Check-in failed", "INVALID_STATE");
  }
  return result.shift;
}

export async function careShiftCheckOut(
  shiftId: string,
  actor: CurrentUser | string,
  options?: { idempotencyKey?: string; deviceRecordedAt?: Date },
) {
  const currentUser: CurrentUser =
    typeof actor === "string"
      ? {
          id: actor,
          email: "",
          name: "",
          phone: null,
          timezone: "Australia/Sydney",
          locale: "en-AU",
          primaryRole: "support_worker",
          roles: ["support_worker"],
        }
      : actor;

  const result = await executeCareAllocationCommand(currentUser, {
    type: "record_attendance",
    careShiftId: shiftId,
    attendanceAction: "check_out",
    deviceRecordedAt: options?.deviceRecordedAt,
    idempotencyKey: options?.idempotencyKey ?? randomUUID(),
  });
  if (!result.shift) {
    throw new CareAllocationError("Check-out failed", "INVALID_STATE");
  }

  if (result.shift.careBookingId) {
    const { ensureServiceLogDraftForShift } = await import(
      "@/lib/care/care-service-log-service"
    );
    await ensureServiceLogDraftForShift(result.shift.id, currentUser.id);
  }

  return result.shift;
}

export async function approveCareShift(shiftId: string, participantId: string) {
  const shift = await prisma.careShift.update({
    where: { id: shiftId },
    data: {
      status: "approved",
      participantApprovalStatus: "approved",
      approvedById: participantId,
      approvedAt: new Date(),
    },
  });

  await createAuditEvent({
    actorUserId: participantId,
    action: "care_shift.approved",
    entityType: "CareShift",
    entityId: shiftId,
    participantId: shift.participantId,
  });

  if (shift.bookingId) {
    await recordBookingTimelineEvent({
      bookingId: shift.bookingId,
      eventType: "booking_completed",
      title: "Care shift approved by participant",
      actorUserId: participantId,
    });
  }

  return shift;
}
