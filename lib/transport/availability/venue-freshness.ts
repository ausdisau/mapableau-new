/**
 * How long venue parking facts stay usable. Kept apart from venue-parking.ts,
 * which reads the database, so browser code can use the same numbers.
 */

/** A count of bays changes rarely; a "free now" count is only good for a short while. */
export const BAYS_TOTAL_MAX_AGE_MS = 180 * 86_400_000;
export const BAYS_FREE_NOW_MAX_AGE_MS = 2 * 3_600_000;
export const DROP_OFF_MAX_AGE_MS = 180 * 86_400_000;
