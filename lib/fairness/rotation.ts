/**
 * Seeded display rotation shared by CareOS and Support Intelligence.
 *
 * Lists shown to participants must not be ordered by name, record age or any
 * hidden score by default. A seed that changes daily gives every eligible option
 * a fair chance of appearing first, while staying stable within a day so the
 * participant can come back to the same list.
 */

/** 32-bit FNV-1a hash; stable across runtimes. */
export function stableHash(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Returns a new array in seeded order; the input is not changed. */
export function rotateBySeed<T>(items: T[], key: (item: T) => string, seed: string): T[] {
  return [...items].sort(
    (a, b) => stableHash(`${seed}:${key(a)}`) - stableHash(`${seed}:${key(b)}`),
  );
}

/** YYYY-MM-DD for an instant in Sydney. */
export function sydneyDateKey(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Sydney",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${read("year")}-${read("month")}-${read("day")}`;
}

/** Seed for daily rotation: the participant plus today's Sydney date. */
export function dailyRotationSeed(participantId: string, now: Date = new Date()): string {
  return `${participantId}:${sydneyDateKey(now)}`;
}
