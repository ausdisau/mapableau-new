/**
 * Turns TfNSW car park readings into what a participant can rely on.
 *
 * TfNSW's own guidance: free = spots − occupancy.total; show "Full" under 1
 * and "Almost full" under 10% of spaces. MapAble adds: the counts are
 * estimates, readings older than 15 minutes are stale, and accessible bays
 * are never counted in this feed, so their availability is always unknown.
 */
import type { TfnswCarPark } from "@/lib/tfnsw/carpark-service";

import { distanceMetres, isValidPoint } from "./geo";
import type { AvailabilityFact, GeoPoint } from "./types";
import { withFreshness } from "./types";

/** TfNSW updates every ~15 s, or at least every 10 minutes. */
export const CARPARK_MAX_AGE_MS = 15 * 60 * 1000;
export const CARPARK_SEARCH_RADIUS_M = 3000;

export type CarParkStatus = "free" | "almost_full" | "full" | "unknown";

export type CarParkReading = {
  facilityId: string;
  name: string;
  suburb: string | null;
  distanceMetres: number;
  status: CarParkStatus;
  /** General spaces free, as an estimate. Null when it can't be worked out. */
  generalSpacesFree: AvailabilityFact<number>;
  totalGeneralSpaces: number | null;
  /** Always unknown: the feed excludes accessible bays. */
  accessibleBays: AvailabilityFact<never>;
};

export const ACCESSIBLE_BAYS_NOT_IN_FEED =
  "TfNSW does not count accessible bays in this feed, so nobody can say from it whether one is free.";

export function carParkStatus(
  free: number | null,
  total: number | null,
): CarParkStatus {
  if (free === null || total === null || total <= 0) return "unknown";
  if (free < 1) return "full";
  if (free < total * 0.1) return "almost_full";
  return "free";
}

export const CAR_PARK_STATUS_WORDS: Record<CarParkStatus, string> = {
  free: "Spaces free",
  almost_full: "Almost full",
  full: "Full",
  unknown: "No reading",
};

export function readCarPark(
  park: TfnswCarPark,
  from: GeoPoint,
  now: Date,
): CarParkReading | null {
  const point = {
    latitude: park.latitude ?? NaN,
    longitude: park.longitude ?? NaN,
  };
  if (!isValidPoint(point)) return null;

  const total = park.totalSpaces;
  const occupied = park.occupiedSpaces;
  const canCount = total !== null && occupied !== null && total > 0;
  // Counters can over-run or reset; clamp to the physical range.
  const free = canCount
    ? Math.min(total, Math.max(0, Math.round(total - occupied)))
    : null;

  const fact = withFreshness<number>(
    canCount
      ? {
          source: "tfnsw_carpark",
          value: free,
          state: park.observedAt ? "confirmed" : "unknown",
          observedAt: park.observedAt,
          note: "Estimated from TfNSW entry and exit counters. Counters can drift.",
        }
      : {
          source: "tfnsw_carpark",
          value: null,
          state: "unknown",
          observedAt: park.observedAt,
          note: "TfNSW sent no usable count for this car park.",
        },
    CARPARK_MAX_AGE_MS,
    now,
    "Older than 15 minutes; the car park may have changed.",
  );
  const status =
    fact.state === "confirmed" ? carParkStatus(fact.value, total) : "unknown";

  return {
    facilityId: park.facilityId,
    name: park.facilityName,
    suburb: park.suburb,
    distanceMetres: distanceMetres(from, point),
    status,
    generalSpacesFree:
      fact.state === "confirmed" || fact.state === "stale"
        ? fact
        : { ...fact, value: null },
    totalGeneralSpaces: total,
    accessibleBays: {
      source: "tfnsw_carpark",
      value: null,
      state: "unknown",
      observedAt: null,
      note: ACCESSIBLE_BAYS_NOT_IN_FEED,
    },
  };
}

/** Nearest car parks within a radius, closest first. */
export function nearestCarParks(
  parks: TfnswCarPark[],
  from: GeoPoint,
  now: Date,
  options: { radiusMetres?: number; limit?: number } = {},
): CarParkReading[] {
  const radius = options.radiusMetres ?? CARPARK_SEARCH_RADIUS_M;
  return parks
    .map((park) => readCarPark(park, from, now))
    .filter(
      (reading): reading is CarParkReading =>
        reading !== null && reading.distanceMetres <= radius,
    )
    .sort((a, b) => a.distanceMetres - b.distanceMetres)
    .slice(0, options.limit ?? 3);
}

/** "~240 general spaces free" — the tilde marks the estimate in text, not only in colour. */
export function describeGeneralSpaces(reading: CarParkReading): string {
  const fact = reading.generalSpacesFree;
  if (fact.value === null) return "No count from TfNSW";
  if (reading.status === "full") return "Full (estimate)";
  return `~${fact.value} general ${fact.value === 1 ? "space" : "spaces"} free`;
}
