import { z } from "zod";

const idempotencyKeySchema = z.string().min(8).max(128);
const reasonSchema = z.string().min(1).max(2000);

const baseCommandSchema = z.object({
  careShiftId: z.string().min(1),
  expectedShiftRevision: z.number().int().positive().optional(),
  idempotencyKey: idempotencyKeySchema,
  reason: reasonSchema.optional(),
});

export const proposeAllocationCommandSchema = baseCommandSchema.extend({
  type: z.literal("propose_allocation"),
  workerProfileId: z.string().min(1),
  staffingSlotId: z.string().min(1).optional(),
  slotIndex: z.number().int().nonnegative().optional(),
  holdExpiresAt: z.coerce.date(),
  requiredCredentialTypes: z.array(z.string()).default([]),
});

export const acceptOfferCommandSchema = z.object({
  type: z.literal("accept_offer"),
  offerId: z.string().min(1),
  expectedShiftRevision: z.number().int().positive().optional(),
  idempotencyKey: idempotencyKeySchema,
});

export const declineOfferCommandSchema = z.object({
  type: z.literal("decline_offer"),
  offerId: z.string().min(1),
  expectedShiftRevision: z.number().int().positive().optional(),
  idempotencyKey: idempotencyKeySchema,
  reason: reasonSchema.optional(),
});

export const confirmAllocationCommandSchema = baseCommandSchema.extend({
  type: z.literal("confirm_allocation"),
  workerProfileId: z.string().min(1),
  staffingSlotId: z.string().min(1).optional(),
  slotIndex: z.number().int().nonnegative().optional(),
  careBookingId: z.string().min(1).optional(),
  shiftOfferId: z.string().min(1).optional(),
  requiredCredentialTypes: z.array(z.string()).default([]),
});

export const amendShiftCommandSchema = baseCommandSchema.extend({
  type: z.literal("amend_shift"),
  startAt: z.coerce.date().optional(),
  endAt: z.coerce.date().optional(),
  location: z.string().max(500).optional(),
  tasks: z.unknown().optional(),
  accessRequirementsSnapshot: z.unknown().optional(),
  reason: reasonSchema,
});

export const cancelAssignmentCommandSchema = baseCommandSchema.extend({
  type: z.literal("cancel_assignment"),
  reason: reasonSchema,
  reservationId: z.string().min(1).optional(),
});

export const cancelOccurrenceCommandSchema = baseCommandSchema.extend({
  type: z.literal("cancel_occurrence"),
  reason: reasonSchema,
});

export const requestSwapCommandSchema = baseCommandSchema.extend({
  type: z.literal("request_swap"),
  proposedWorkerProfileId: z.string().min(1),
  reason: reasonSchema,
});

export const approveSwapCommandSchema = baseCommandSchema.extend({
  type: z.literal("approve_swap"),
  exceptionId: z.string().min(1),
  approved: z.boolean(),
  reason: reasonSchema.optional(),
});

export const recordAttendanceCommandSchema = baseCommandSchema.extend({
  type: z.literal("record_attendance"),
  attendanceAction: z.enum(["check_in", "check_out"]),
  deviceRecordedAt: z.coerce.date().optional(),
  latPlaceholder: z.number().optional(),
  lngPlaceholder: z.number().optional(),
});

export const recordWorkerNotesCommandSchema = baseCommandSchema.extend({
  type: z.literal("record_worker_notes"),
  workerNotes: z.string().max(5000),
});

export const careAllocationCommandSchema = z.discriminatedUnion("type", [
  proposeAllocationCommandSchema,
  acceptOfferCommandSchema,
  declineOfferCommandSchema,
  confirmAllocationCommandSchema,
  amendShiftCommandSchema,
  cancelAssignmentCommandSchema,
  cancelOccurrenceCommandSchema,
  requestSwapCommandSchema,
  approveSwapCommandSchema,
  recordAttendanceCommandSchema,
  recordWorkerNotesCommandSchema,
]);

export type CareAllocationCommand = z.infer<typeof careAllocationCommandSchema>;
export type CareAllocationCommandType = CareAllocationCommand["type"];
