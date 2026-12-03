import type { CurrentUser } from "@/lib/auth/current-user";
import {
  CareAllocationError,
  executeCareAllocationCommand,
  localWallTimeToUtc,
} from "@/lib/care/allocation";
import { prisma } from "@/lib/prisma";

export type SeriesAmendScope = "this" | "this_and_following" | "whole_series";

const HISTORICAL_STATUSES = new Set(["cancelled", "completed", "approved"]);

function wallClockParts(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? "NaN");
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
  };
}

function formatHhMm(hour: number, minute: number): string {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/**
 * Apply a material amendment across occurrence scopes.
 *
 * For series scopes, `startAt`/`endAt` are treated as the intended local
 * wall-clock times of day (in the schedule timezone). Each occurrence keeps
 * its calendar date; absolute instants are recomputed per date.
 * Completed/approved history is protected. Partial conflicts are returned.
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
  scheduleUpdated: boolean;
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
      scheduleUpdated: false,
    };
  }

  const schedule = await prisma.careRecurringSchedule.findUnique({
    where: { id: anchor.recurringScheduleId },
  });
  if (!schedule) {
    throw new CareAllocationError("Recurring schedule not found", "NOT_FOUND");
  }
  const timeZone = schedule.timezone || "Australia/Sydney";

  const where =
    input.scope === "this"
      ? { id: anchor.id }
      : input.scope === "this_and_following"
        ? {
            recurringScheduleId: anchor.recurringScheduleId,
            startAt: { gte: anchor.startAt },
          }
        : {
            recurringScheduleId: anchor.recurringScheduleId,
          };

  const targets = await prisma.careShift.findMany({
    where,
    select: {
      id: true,
      startAt: true,
      endAt: true,
      status: true,
      occurrenceDate: true,
    },
    orderBy: { startAt: "asc" },
  });

  const succeeded: string[] = [];
  const conflicts: Array<{ careShiftId: string; code: string; message: string }> =
    [];

  const templateStart = input.startAt
    ? wallClockParts(input.startAt, timeZone)
    : null;
  const templateEnd = input.endAt
    ? wallClockParts(input.endAt, timeZone)
    : null;

  for (const target of targets) {
    if (HISTORICAL_STATUSES.has(target.status)) {
      conflicts.push({
        careShiftId: target.id,
        code: "INVALID_STATE",
        message: `Skipped historical occurrence in status ${target.status}`,
      });
      continue;
    }

    let startAt = input.startAt;
    let endAt = input.endAt;

    if (input.scope !== "this" && (templateStart || templateEnd)) {
      const dateParts = wallClockParts(target.startAt, timeZone);
      if (templateStart) {
        const converted = localWallTimeToUtc({
          year: dateParts.year,
          month: dateParts.month,
          day: dateParts.day,
          hour: templateStart.hour,
          minute: templateStart.minute,
          timeZone,
        });
        if (!converted.ok) {
          conflicts.push({
            careShiftId: target.id,
            code: converted.code,
            message: converted.message,
          });
          continue;
        }
        startAt = converted.instant;
      }
      if (templateEnd) {
        const converted = localWallTimeToUtc({
          year: dateParts.year,
          month: dateParts.month,
          day: dateParts.day,
          hour: templateEnd.hour,
          minute: templateEnd.minute,
          timeZone,
        });
        if (!converted.ok) {
          conflicts.push({
            careShiftId: target.id,
            code: converted.code,
            message: converted.message,
          });
          continue;
        }
        endAt = converted.instant;
        // Overnight: if end wall clock is before start, roll end to next calendar day
        if (startAt && endAt <= startAt) {
          const nextDay = new Date(
            Date.UTC(dateParts.year, dateParts.month - 1, dateParts.day + 1),
          );
          const nextParts = wallClockParts(nextDay, timeZone);
          // Prefer advancing by calendar day in the schedule TZ via local conversion.
          const rolled = localWallTimeToUtc({
            year: dateParts.year,
            month: dateParts.month,
            day: dateParts.day + 1,
            hour: templateEnd.hour,
            minute: templateEnd.minute,
            timeZone,
          });
          if (rolled.ok) {
            endAt = rolled.instant;
          } else {
            void nextParts;
            conflicts.push({
              careShiftId: target.id,
              code: rolled.code,
              message: rolled.message,
            });
            continue;
          }
        }
      }
    }

    try {
      await executeCareAllocationCommand(input.actor, {
        type: "amend_shift",
        careShiftId: target.id,
        startAt,
        endAt,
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

  let scheduleUpdated = false;
  if (
    (input.scope === "this_and_following" || input.scope === "whole_series") &&
    (templateStart || templateEnd)
  ) {
    await prisma.careRecurringSchedule.update({
      where: { id: schedule.id },
      data: {
        startTimeLocal: templateStart
          ? formatHhMm(templateStart.hour, templateStart.minute)
          : schedule.startTimeLocal,
        endTimeLocal: templateEnd
          ? formatHhMm(templateEnd.hour, templateEnd.minute)
          : schedule.endTimeLocal,
      },
    });
    scheduleUpdated = true;
  }

  return {
    attempted: targets.length,
    succeeded,
    conflicts,
    scheduleUpdated,
  };
}
