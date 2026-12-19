/**
 * MapAble NDIS evidence SDK — the evidence shape every port returns.
 *
 * The SDK supplies evidence to the readiness ledger. It never decides funding,
 * eligibility, registration outcomes or a match (MA-AI-034).
 */
import type { EvidenceState } from "@/lib/support-intelligence/types";

import { NDIS_SOURCES, type NdisSourceId } from "./sources";

export type { EvidenceState };

export type NdisEvidence<T> = {
  source: NdisSourceId;
  /** MapAble-side value shape. Null whenever the state is "unknown". */
  value: T | null;
  state: EvidenceState;
  /** When the source was read or the human check was made (ISO 8601). */
  observedAt: string | null;
  /** The stored consent that allowed a participant-data read, if any. */
  consentId: string | null;
  /** True for fixtures; synthetic evidence never reaches a real participant. */
  synthetic: boolean;
  /** Plain-language reason, shown beside the ledger entry. */
  note: string;
};

export function unknownEvidence<T>(source: NdisSourceId, note: string): NdisEvidence<T> {
  return {
    source,
    value: null,
    state: "unknown",
    observedAt: null,
    consentId: null,
    synthetic: false,
    note,
  };
}

/**
 * Marks evidence older than the source's freshness window as stale.
 * Unknown, conflict and withdrawn evidence keep their state.
 */
export function applyFreshness<T>(
  evidence: NdisEvidence<T>,
  now: Date = new Date(),
): NdisEvidence<T> {
  if (evidence.state !== "confirmed" && evidence.state !== "declared") return evidence;
  if (!evidence.observedAt) return evidence;
  const observed = new Date(evidence.observedAt).getTime();
  if (!Number.isFinite(observed)) {
    return { ...evidence, state: "unknown", value: null, note: "The observation date could not be read." };
  }
  const maxAgeMs = NDIS_SOURCES[evidence.source].maxAgeDays * 86_400_000;
  if (now.getTime() - observed <= maxAgeMs) return evidence;
  return {
    ...evidence,
    state: "stale",
    note: `${evidence.note} Older than ${NDIS_SOURCES[evidence.source].maxAgeDays} days; check again.`,
  };
}
