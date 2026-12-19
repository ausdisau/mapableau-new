/**
 * Worker screening evidence.
 *
 * The NDIS Worker Screening Database has no API. An employer (or a self- or
 * plan-managed participant) checks a clearance in the NDIS Commission portal.
 * MapAble may only call a clearance "confirmed" when a named person recorded
 * that check; a status typed into a worker profile is "declared".
 */
import { applyFreshness, unknownEvidence, type NdisEvidence } from "./evidence";

export type ScreeningOutcome = "cleared" | "excluded" | "pending" | "not_found";

export type ScreeningRecord = {
  /** Status as held on the MapAble worker profile, if any. */
  recordedStatus?: string | null;
  /** A portal check a named person made, if any. */
  portalCheck?: {
    outcome: ScreeningOutcome;
    checkedAt: string;
    checkedBy: string;
    expiresOn?: string | null;
  } | null;
};

const CLEARED_WORDS = /^(verified|cleared|clearance|approved|current)$/i;

export function screeningEvidence(
  record: ScreeningRecord,
  now: Date = new Date(),
): NdisEvidence<ScreeningOutcome> {
  const check = record.portalCheck;
  if (check && check.checkedBy.trim()) {
    const expired =
      check.expiresOn && Number.isFinite(new Date(check.expiresOn).getTime())
        ? new Date(check.expiresOn).getTime() < now.getTime()
        : false;
    return applyFreshness(
      {
        source: "worker_screening",
        value: expired ? "not_found" : check.outcome,
        state: expired ? "stale" : "confirmed",
        observedAt: check.checkedAt,
        consentId: null,
        synthetic: false,
        note: expired
          ? "The recorded clearance has expired."
          : "Checked in the NDIS Commission portal by a named person.",
      },
      now,
    );
  }
  const recorded = record.recordedStatus?.trim();
  if (recorded && CLEARED_WORDS.test(recorded)) {
    return {
      source: "worker_screening",
      value: "cleared",
      state: "declared",
      observedAt: null,
      consentId: null,
      synthetic: false,
      note: "Recorded on the worker profile, not yet checked in the NDIS Commission portal.",
    };
  }
  return unknownEvidence(
    "worker_screening",
    recorded
      ? `The worker profile says “${recorded}”, which is not a clearance.`
      : "No screening clearance is recorded.",
  );
}
