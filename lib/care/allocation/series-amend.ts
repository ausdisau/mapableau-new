import type { CurrentUser } from "@/lib/auth/current-user";
import {
  CareAllocationError,
  executeCareAllocationCommand,
} from "@/lib/care/allocation";
import { prisma } from "@/lib/prisma";

export type SeriesAmendScope = "this" | "this_and_following" | "whole_series";

/**
 * Apply a material amendment across occurrence scopes.
 * All writes go through allocation commands; approvals are invalidated per occurrence.
 */
export async function amendCareSeriesOccurrences(input: {
  actor: CurrentUser;
  careShiftId: string;
  scope: SeriesAmendScope;
  reason: string;
  startAt?: Date;
  endAt?: Date;
  location?: string;
  idempotencyKeyPrefix: string;
}): Promise<{
  attempted: number;
  succeeded: string[];
  conflicts: Array<{ careShiftId: string; code: string; message: string }>;
}> {
  const anchor = await prisma.careShift.findUnique({
    where: { id: input.careShiftId },
  });
  if (!anchor) {
    throw new CareAllocationError("Care shift not found", "NOT_FOUND");
  }
  if (!anchor.recurringScheduleId) {
    const result = await executeCareAllocationCommand(input.actor, {
      type: "amend_shift",
      careShiftId: anchor.id,
      startAt: input.startAt,
      endAt: input.endAt,
      location: input.location,
      reason: input.reason,
      idempotencyKey: `${input.idempotencyKeyPrefix}:single`,
    });
    return {
      attempted: 1,
      succeeded: [result.careShiftId],
      conflicts: [],
    };
  }

  const where =
    input.scope === "this"
      ? { id: anchor.id }
      : input.scope === "this_and_following"
        ? {
            recurringScheduleId: anchor.recurringScheduleId,
            startAt: { gte: anchor.startAt },
            status: { not: "cancelled" as const },
          }
        : {
            recurringScheduleId: anchor.recurringScheduleId,
            status: { not: "cancelled" as const },
          };

  const targets = await prisma.careShift.findMany({
    where,
    select: { id: true },
    orderBy: { startAt: "asc" },
  });

  const succeeded: string[] = [];
  const conflicts: Array<{ careShiftId: string; code: string; message: string }> =
    [];

  for (const target of targets) {
    try {
      await executeCareAllocationCommand(input.actor, {
        type: "amend_shift",
        careShiftId: target.id,
        startAt: input.startAt,
        endAt: input.endAt,
        location: input.location,
        reason: input.reason,
        idempotencyKey: `${input.idempotencyKeyPrefix}:${target.id}`,
      });
      succeeded.push(target.id);
    } catch (error) {
      if (error instanceof CareAllocationError) {
        conflicts.push({
          careShiftId: target.id,
          code: error.code,
          message: error.message,
        });
      } else {
        throw error;
      }
    }
  }

  return { attempted: targets.length, succeeded, conflicts };
}
