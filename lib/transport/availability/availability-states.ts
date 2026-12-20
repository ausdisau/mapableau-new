/**
 * Pure: the eight availability states shown beside a parking or transport
 * option, and how each existing reading maps onto them.
 *
 * Availability answers "can I use it?"; the evidence state beside it answers
 * "how far can I trust that?". They are shown together and never merged:
 * "Available · Said, not checked" is honest, "Available" alone is not.
 *
 * A state is only ever drawn from a reading. Missing information is
 * "Unknown", never "Available".
 *
 * Browser-safe: no value import from any module that reads the database.
 */
import type { CarParkReading } from "./carparks";
import type { EvidenceState } from "./types";
import { BAYS_FREE_NOW_MAX_AGE_MS } from "./venue-freshness";
import type { VenueParkingFacts } from "./venue-parking";

export const AVAILABILITY_STATES = [
  "available",
  "limited",
  "occupied",
  "temporarily_unavailable",
  "out_of_service",
  "awaiting_verification",
  "stale",
  "unknown",
] as const;

export type AvailabilityState = (typeof AVAILABILITY_STATES)[number];

export const AVAILABILITY_WORDS: Record<AvailabilityState, string> = {
  available: "Available",
  limited: "Limited availability",
  occupied: "Occupied",
  temporarily_unavailable: "Temporarily unavailable",
  out_of_service: "Out of service",
  awaiting_verification: "Awaiting verification",
  stale: "Stale information",
  unknown: "Unknown",
};

export const AVAILABILITY_MEANINGS: Record<AvailabilityState, string> = {
  available: "A recent reading says there is space.",
  limited: "A recent reading says only a little space is left.",
  occupied: "A recent reading says there is no space.",
  temporarily_unavailable: "Closed or paused for now.",
  out_of_service: "Not working, or not running.",
  awaiting_verification: "Readings disagree, so nobody can say yet.",
  stale: "The last reading is too old to rely on.",
  unknown: "Nobody has said.",
};

/** States someone could plan around, if the evidence is good enough. */
export const USABLE_STATES: ReadonlySet<AvailabilityState> = new Set([
  "available",
  "limited",
]);

/**
 * A TfNSW car park. The reading is about general spaces only; accessible bays
 * are never counted in that feed, so this never says one is free.
 */
export function carParkAvailability(
  reading: CarParkReading,
): AvailabilityState {
  if (reading.generalSpacesFree.state === "stale") return "stale";
  switch (reading.status) {
    case "free":
      return "available";
    case "almost_full":
      return "limited";
    case "full":
      return "occupied";
    default:
      return "unknown";
  }
}

/**
 * Accessible bays at the venue, for the arrival time. Only a "free now" update
 * near the arrival time can say available or occupied; a bay count alone says
 * the bays exist, not whether one will be free. Returns null when the venue
 * says it has no accessible bays, because there is nothing to be available.
 */
export function venueBayAvailability(
  venue: VenueParkingFacts | null,
  arriveAt: Date,
): AvailabilityState | null {
  if (!venue) return "unknown";
  const freeNow = venue.baysFreeNow;
  if (freeNow.state === "conflict") return "awaiting_verification";
  if (freeNow.value !== null && freeNow.state === "stale") return "stale";
  if (freeNow.value !== null && freeNow.state === "declared") {
    const observed = freeNow.observedAt ? Date.parse(freeNow.observedAt) : NaN;
    const coversArrival =
      Number.isFinite(observed) &&
      Math.abs(arriveAt.getTime() - observed) <= BAYS_FREE_NOW_MAX_AGE_MS;
    if (coversArrival) return freeNow.value > 0 ? "available" : "occupied";
  }
  const total = venue.baysTotal;
  if (total.state === "conflict") return "awaiting_verification";
  if (total.value === 0 && total.state !== "withdrawn") return null;
  return "unknown";
}

/**
 * Access Graph confidence, in the ledger's evidence words. Only MapAble's own
 * checks count as confirmed; anything a venue or a member said is "declared".
 */
export function evidenceFromConfidence(confidence: string): EvidenceState {
  switch (confidence) {
    case "mapable_verified":
    case "mapable_accredited":
      return "confirmed";
    case "venue_claimed":
    case "user_reported":
    case "multiple_user_reports":
      return "declared";
    default:
      return "unknown";
  }
}
