import type {
  BusyInterval,
  Occurrence,
  OccurrenceFit,
  WeeklyAvailability,
} from "./types";

const MINUTE = 60_000;
const DAY_NAMES = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
] as const;

type LocalParts = {
  dayOfWeek: WeeklyAvailability["dayOfWeek"];
  /** Minutes after local midnight. */
  minutes: number;
};

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatter(timezone: string): Intl.DateTimeFormat {
  let cached = formatterCache.get(timezone);
  if (!cached) {
    cached = new Intl.DateTimeFormat("en-AU", {
      timeZone: timezone,
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    formatterCache.set(timezone, cached);
  }
  return cached;
}

const SHORT_DAY: Record<string, LocalParts["dayOfWeek"]> = {
  Sun: "SUNDAY",
  Mon: "MONDAY",
  Tue: "TUESDAY",
  Wed: "WEDNESDAY",
  Thu: "THURSDAY",
  Fri: "FRIDAY",
  Sat: "SATURDAY",
};

export function localParts(date: Date, timezone: string): LocalParts {
  const parts = formatter(timezone).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const weekday = SHORT_DAY[get("weekday")] ?? DAY_NAMES[date.getUTCDay()];
  return {
    dayOfWeek: weekday,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

export function parseClock(value: string, isEnd: boolean): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return isEnd ? 0 : 24 * 60;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  // "23:59" and "24:00" both mean "until midnight".
  if (isEnd && minutes >= 23 * 60 + 59) return 24 * 60;
  return minutes;
}

/**
 * Split [start, end) into pieces that each sit inside one local calendar day
 * of `timezone`, so a 22:00–01:00 shift needs cover on both days.
 */
function splitByLocalDay(start: Date, end: Date, timezone: string) {
  const pieces: Array<{ day: LocalParts["dayOfWeek"]; from: number; to: number }> = [];
  let cursor = start;
  let guard = 0;
  while (cursor < end && guard < 32) {
    guard += 1;
    const local = localParts(cursor, timezone);
    const minutesLeftToday = 24 * 60 - local.minutes;
    const pieceEnd = new Date(Math.min(end.getTime(), cursor.getTime() + minutesLeftToday * MINUTE));
    const length = Math.round((pieceEnd.getTime() - cursor.getTime()) / MINUTE);
    pieces.push({ day: local.dayOfWeek, from: local.minutes, to: local.minutes + length });
    cursor = pieceEnd;
  }
  return pieces;
}

/** True when the weekly windows fully cover [start, end). Each window is read in its own timezone. */
export function availabilityCovers(
  windows: WeeklyAvailability[],
  start: Date,
  end: Date,
): boolean {
  if (windows.length === 0) return false;
  const byZone = new Map<string, WeeklyAvailability[]>();
  for (const window of windows) {
    const list = byZone.get(window.timezone) ?? [];
    list.push(window);
    byZone.set(window.timezone, list);
  }
  for (const [timezone, zoneWindows] of byZone) {
    const pieces = splitByLocalDay(start, end, timezone);
    const covered = pieces.every((piece) =>
      zoneWindows.some(
        (window) =>
          window.dayOfWeek === piece.day &&
          parseClock(window.startTime, false) <= piece.from &&
          parseClock(window.endTime, true) >= piece.to,
      ),
    );
    if (covered) return true;
  }
  return false;
}

export function conflictsWithBusy(
  busy: BusyInterval[],
  start: Date,
  end: Date,
  bufferMinutes: number,
): boolean {
  const from = start.getTime() - bufferMinutes * MINUTE;
  const to = end.getTime() + bufferMinutes * MINUTE;
  return busy.some((interval) => {
    const busyStart = new Date(interval.startAt).getTime();
    const busyEnd = new Date(interval.endAt).getTime();
    return busyStart < to && busyEnd > from;
  });
}

export function buildOccurrences(params: {
  startAt: string;
  durationMinutes: number;
  recurrence?: { frequency: "weekly" | "fortnightly"; count: number } | null;
}): Occurrence[] {
  const first = new Date(params.startAt);
  const count = params.recurrence ? Math.max(1, Math.min(params.recurrence.count, 26)) : 1;
  const stepDays = params.recurrence?.frequency === "fortnightly" ? 14 : 7;
  return Array.from({ length: count }, (_, index) => {
    // Calendar step in UTC keeps the wall-clock time stable except across a
    // DST change, where availability is re-checked per occurrence anyway.
    const start = new Date(first.getTime() + index * stepDays * 86_400_000);
    const end = new Date(start.getTime() + params.durationMinutes * MINUTE);
    return {
      id: `occ-${index + 1}`,
      startAt: start.toISOString(),
      endAt: end.toISOString(),
    };
  });
}

/**
 * Fit one occurrence against a worker's weekly availability and existing shifts.
 * Tries the requested start first, then 15-minute steps outward within the
 * person's own flexibility. Earlier wins ties, so the result is deterministic.
 */
export function fitOccurrence(params: {
  occurrence: Occurrence;
  availability: WeeklyAvailability[];
  busy: BusyInterval[];
  flexibilityMinutes: number;
  travelBufferMinutes: number;
}): OccurrenceFit {
  const { occurrence } = params;
  if (params.availability.length === 0) {
    return {
      occurrenceId: occurrence.id,
      fits: false,
      proposedStartAt: null,
      proposedEndAt: null,
      reason: "no_availability_recorded",
    };
  }
  const start = new Date(occurrence.startAt);
  const duration = new Date(occurrence.endAt).getTime() - start.getTime();
  const offsets = [0];
  for (let step = 15; step <= params.flexibilityMinutes; step += 15) {
    offsets.push(-step, step);
  }

  let sawAvailability = false;
  for (const offset of offsets) {
    const candidateStart = new Date(start.getTime() + offset * MINUTE);
    const candidateEnd = new Date(candidateStart.getTime() + duration);
    if (!availabilityCovers(params.availability, candidateStart, candidateEnd)) continue;
    sawAvailability = true;
    if (conflictsWithBusy(params.busy, candidateStart, candidateEnd, params.travelBufferMinutes)) {
      continue;
    }
    return {
      occurrenceId: occurrence.id,
      fits: true,
      proposedStartAt: candidateStart.toISOString(),
      proposedEndAt: candidateEnd.toISOString(),
      reason: offset === 0 ? "fits_requested_time" : "fits_within_flexibility",
    };
  }

  return {
    occurrenceId: occurrence.id,
    fits: false,
    proposedStartAt: null,
    proposedEndAt: null,
    reason: sawAvailability ? "conflicts_with_existing_shift" : "outside_availability",
  };
}
