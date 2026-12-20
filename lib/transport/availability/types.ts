/**
 * Shapes shared by the parking and transport availability tool.
 *
 * Every fact carries the same evidence states as the care check and the NDIS
 * evidence SDK, so the participant sees one ledger language everywhere:
 * confirmed, declared ("said, not checked"), unknown, conflict, stale and
 * withdrawn. Live sensor counts are "confirmed" only while fresh, and are
 * always labelled as estimates because TfNSW says the counters can drift.
 */
import type { EvidenceState } from "@/lib/support-intelligence/types";

export type { EvidenceState };

export type AvailabilitySource =
  | "tfnsw_carpark"
  | "venue_declared"
  | "provider_declared"
  | "mapable_trip_requests"
  | "ndis_pricing_schedule"
  | "ndis_provider_finder"
  | "ndia_budget";

export type AvailabilityFact<T> = {
  source: AvailabilitySource;
  value: T | null;
  state: EvidenceState;
  /** When the source last observed this (ISO 8601), if known. */
  observedAt: string | null;
  /** Plain-language reason, shown beside the ledger row. */
  note: string;
};

export type GeoPoint = { latitude: number; longitude: number };

export type AvailabilityFailure = {
  ok: false;
  reason: "disabled" | "not_found" | "forbidden" | "invalid" | "upstream";
  message: string;
};

export function unknownFact<T>(
  source: AvailabilitySource,
  note: string,
): AvailabilityFact<T> {
  return { source, value: null, state: "unknown", observedAt: null, note };
}

/**
 * Marks a confirmed or declared fact stale once it is older than `maxAgeMs`.
 * Unknown, conflict and withdrawn facts keep their state.
 */
export function withFreshness<T>(
  fact: AvailabilityFact<T>,
  maxAgeMs: number,
  now: Date,
  staleNote: string,
): AvailabilityFact<T> {
  if (fact.state !== "confirmed" && fact.state !== "declared") return fact;
  if (!fact.observedAt) return fact;
  const observed = Date.parse(fact.observedAt);
  if (!Number.isFinite(observed)) {
    return {
      ...fact,
      state: "unknown",
      value: null,
      note: "The time of this reading could not be read.",
    };
  }
  if (now.getTime() - observed <= maxAgeMs) return fact;
  return { ...fact, state: "stale", note: `${fact.note} ${staleNote}`.trim() };
}
