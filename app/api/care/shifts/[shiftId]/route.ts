import { randomUUID } from "crypto";

import { requireApiSession } from "@/lib/api/auth-handler";
import { jsonError, jsonOk } from "@/lib/api/response";
import {
  assertCanViewCareShift,
  CareAccessError,
} from "@/lib/care/access-control";
import {
  CareAllocationError,
  executeCareAllocationCommand,
  httpStatusForAllocationError,
} from "@/lib/care/allocation";
import { prisma } from "@/lib/prisma";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ shiftId: string }> },
) {
  const user = await requireApiSession();
  if (user instanceof Response) return user;
  const { shiftId } = await params;

  const shift = await prisma.careShift.findUnique({
    where: { id: shiftId },
    include: { careRequest: true, workerProfile: true },
  });
  if (!shift) return jsonError("Not found", 404);

  try {
    await assertCanViewCareShift(user, shift);
  } catch (e) {
    if (e instanceof CareAccessError) {
      return jsonError(e.message, e.code === "NOT_FOUND" ? 404 : 403);
    }
    throw e;
  }

  return jsonOk({ shift });
}

/**
 * Explicit lifecycle commands only. Free-form workerProfileId/status mutation is disabled.
 */
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ shiftId: string }> },
) {
  const user = await requireApiSession();
  if (user instanceof Response) return user;
  const { shiftId } = await params;

  const existing = await prisma.careShift.findUnique({
    where: { id: shiftId },
  });
  if (!existing) return jsonError("Not found", 404);

  const body = (await req.json()) as Record<string, unknown>;
  let action = typeof body.action === "string" ? body.action : undefined;

  // Shorthand: notes-only body maps to record_worker_notes.
  if (
    !action &&
    typeof body.workerNotes === "string" &&
    body.workerProfileId === undefined &&
    body.status === undefined
  ) {
    action = "record_worker_notes";
  }

  if (!action) {
    return jsonError(
      "Free-form shift mutation is disabled. Use explicit allocation commands (record_worker_notes, record_attendance, amend_shift, cancel_occurrence).",
      410,
    );
  }

  if (body.workerProfileId !== undefined && action !== "confirm_allocation") {
    return jsonError(
      "Direct workerProfileId mutation is disabled. Use confirm_allocation / offer acceptance commands.",
      410,
    );
  }

  const idempotencyKey =
    typeof body.idempotencyKey === "string"
      ? body.idempotencyKey
      : randomUUID();

  try {
    let command: Record<string, unknown>;
    switch (action) {
      case "record_worker_notes":
        command = {
          type: "record_worker_notes",
          careShiftId: shiftId,
          workerNotes: body.workerNotes,
          expectedShiftRevision: body.expectedShiftRevision,
          idempotencyKey,
        };
        break;
      case "record_attendance":
        command = {
          type: "record_attendance",
          careShiftId: shiftId,
          attendanceAction: body.attendanceAction,
          deviceRecordedAt: body.deviceRecordedAt,
          latPlaceholder: body.latPlaceholder,
          lngPlaceholder: body.lngPlaceholder,
          expectedShiftRevision: body.expectedShiftRevision,
          idempotencyKey,
        };
        break;
      case "amend_shift":
        command = {
          type: "amend_shift",
          careShiftId: shiftId,
          startAt: body.startAt,
          endAt: body.endAt,
          location: body.location,
          tasks: body.tasks,
          accessRequirementsSnapshot: body.accessRequirementsSnapshot,
          reason: body.reason,
          expectedShiftRevision: body.expectedShiftRevision,
          idempotencyKey,
        };
        break;
      case "cancel_occurrence":
        command = {
          type: "cancel_occurrence",
          careShiftId: shiftId,
          reason: body.reason,
          expectedShiftRevision: body.expectedShiftRevision,
          idempotencyKey,
        };
        break;
      default:
        return jsonError(
          "Unsupported action. Free-form workerProfileId/status updates are disabled.",
          410,
        );
    }

    const result = await executeCareAllocationCommand(user, command);
    return jsonOk({ shift: result.shift, result });
  } catch (e) {
    if (e instanceof CareAllocationError) {
      return jsonError(e.message, httpStatusForAllocationError(e.code));
    }
    throw e;
  }
}
