const SYDNEY = "Australia/Sydney";

const SYDNEY_PARTS = new Intl.DateTimeFormat("en-AU", {
  timeZone: SYDNEY,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** Sydney's UTC offset, in milliseconds, at a given instant. */
function sydneyOffsetMs(instant: number): number {
  const parts = SYDNEY_PARTS.formatToParts(new Date(instant));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return asUtc - instant;
}

/**
 * Turns a `datetime-local` value ("2026-12-25T10:00") read as Sydney
 * wall-clock time into an ISO instant, whatever the device's timezone.
 * `new Date(value)` would use the device's timezone instead.
 */
export function sydneyWallTimeToIso(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute] = match.map(Number) as number[];
  const wall = Date.UTC(year!, month! - 1, day!, hour!, minute!);
  // Second pass settles the offset when the first guess crosses a DST change.
  const first = wall - sydneyOffsetMs(wall);
  const instant = wall - sydneyOffsetMs(first);
  return new Date(instant).toISOString();
}
