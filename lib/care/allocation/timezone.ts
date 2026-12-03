/**
 * Local wall-clock → UTC conversion with explicit DST ambiguity handling.
 * Ambiguous (fold) local times are rejected; missing (gap) times are rejected.
 */

export type LocalInstantResult =
  | { ok: true; instant: Date }
  | {
      ok: false;
      code: "AMBIGUOUS_LOCAL_TIME" | "SKIPPED_LOCAL_TIME" | "INVALID_TIMEZONE";
      message: string;
    };

function zonedParts(
  instant: Date,
  timeZone: string,
): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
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
    second: get("second"),
  };
}

function matchesLocal(
  instant: Date,
  timeZone: string,
  local: {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
  },
): boolean {
  const p = zonedParts(instant, timeZone);
  return (
    p.year === local.year &&
    p.month === local.month &&
    p.day === local.day &&
    p.hour === local.hour &&
    p.minute === local.minute
  );
}

/**
 * Convert a calendar date + local HH:MM in `timeZone` to a UTC Date.
 * Rejects DST gaps and folds instead of guessing.
 */
export function localWallTimeToUtc(input: {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  timeZone: string;
}): LocalInstantResult {
  try {
    // Probe around the intended UTC guess using a formatter-based search.
    const guessUtc = Date.UTC(
      input.year,
      input.month - 1,
      input.day,
      input.hour,
      input.minute,
      0,
      0,
    );
    const candidates: Date[] = [];
    for (const offsetHours of [-14, -11, -10, -9, 0, 10, 11, 14]) {
      const candidate = new Date(guessUtc - offsetHours * 3600_000);
      if (matchesLocal(candidate, input.timeZone, input)) {
        candidates.push(candidate);
      }
    }
    // Deduplicate by epoch ms
    const unique = [
      ...new Map(candidates.map((d) => [d.getTime(), d])).values(),
    ];

    if (unique.length === 0) {
      return {
        ok: false,
        code: "SKIPPED_LOCAL_TIME",
        message: `Local time ${input.year}-${input.month}-${input.day} ${String(input.hour).padStart(2, "0")}:${String(input.minute).padStart(2, "0")} does not exist in ${input.timeZone} (DST gap).`,
      };
    }
    if (unique.length > 1) {
      return {
        ok: false,
        code: "AMBIGUOUS_LOCAL_TIME",
        message: `Local time ${input.year}-${input.month}-${input.day} ${String(input.hour).padStart(2, "0")}:${String(input.minute).padStart(2, "0")} is ambiguous in ${input.timeZone} (DST fold).`,
      };
    }
    return { ok: true, instant: unique[0]! };
  } catch {
    return {
      ok: false,
      code: "INVALID_TIMEZONE",
      message: `Invalid timezone or local time for ${input.timeZone}`,
    };
  }
}

export function parseHhMm(value: string): { hours: number; minutes: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) throw new Error(`INVALID_LOCAL_TIME:${value}`);
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    throw new Error(`INVALID_LOCAL_TIME:${value}`);
  }
  return { hours, minutes };
}

export function dateKeyInTimeZone(date: Date, timeZone: string): string {
  const p = zonedParts(date, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}
