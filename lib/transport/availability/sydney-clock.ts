/**
 * Sydney wall-clock helpers. TfNSW stamps car park messages in Sydney local
 * time with no offset ("2026-12-20T10:23:01"), and participants pick times
 * in Sydney time whatever their device says.
 */
export const SYDNEY_TIME_ZONE = "Australia/Sydney";

const SYDNEY_PARTS = new Intl.DateTimeFormat("en-AU", {
  timeZone: SYDNEY_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function sydneyParts(instant: number) {
  const parts = SYDNEY_PARTS.formatToParts(new Date(instant));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

/** Sydney's UTC offset, in milliseconds, at a given instant. */
function sydneyOffsetMs(instant: number): number {
  const p = sydneyParts(instant);
  return (
    Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - instant
  );
}

/**
 * Reads "YYYY-MM-DDTHH:mm" or "YYYY-MM-DDTHH:mm:ss" (optionally with a space
 * instead of "T") as Sydney wall-clock time and returns the ISO instant.
 * Strings that already carry an offset or "Z" are parsed as given.
 */
export function sydneyWallClockToIso(value: string): string | null {
  const trimmed = value.trim();
  if (/(Z|[+-]\d{2}:?\d{2})$/.test(trimmed)) {
    const instant = Date.parse(trimmed);
    return Number.isFinite(instant) ? new Date(instant).toISOString() : null;
  }
  const match =
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/.exec(
      trimmed,
    );
  if (!match) return null;
  const [year, month, day, hour, minute, second] = match
    .slice(1)
    .map((part) => Number(part ?? 0)) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59
  ) {
    return null;
  }
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  // Second pass settles the offset when the first guess crosses a DST change.
  const first = wall - sydneyOffsetMs(wall);
  const instant = wall - sydneyOffsetMs(first);
  // A time skipped when clocks go forward (2:30 am on the first Sunday in
  // October) doesn't exist in Sydney; say so rather than shift it.
  const back = sydneyParts(instant);
  if (
    back.year !== year ||
    back.month !== month ||
    back.day !== day ||
    back.hour !== hour ||
    back.minute !== minute
  ) {
    return null;
  }
  return new Date(instant).toISOString();
}

/**
 * A `datetime-local` value ("2026-12-20T11:00") for an instant in Sydney time,
 * rounded up to the next quarter hour.
 */
export function toSydneyWallClockInput(instant: Date): string {
  const quarter = 15 * 60_000;
  const p = sydneyParts(Math.ceil(instant.getTime() / quarter) * quarter);
  const two = (value: number) => String(value).padStart(2, "0");
  return `${p.year}-${two(p.month)}-${two(p.day)}T${two(p.hour)}:${two(p.minute)}`;
}

/** Hour of day (0–23) in Sydney for an instant. */
export function sydneyHour(instant: Date): number {
  return sydneyParts(instant.getTime()).hour;
}

/** "10:42 am" in Sydney time, for "as of" labels. */
export function formatSydneyClock(iso: string): string {
  return new Intl.DateTimeFormat("en-AU", {
    timeZone: SYDNEY_TIME_ZONE,
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

/** "Sat 20 Dec, 10:42 am" in Sydney time. */
export function formatSydneyDateTime(iso: string): string {
  return new Intl.DateTimeFormat("en-AU", {
    timeZone: SYDNEY_TIME_ZONE,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}
