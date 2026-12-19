import { termsMatch } from "./requirements";
import { fitOccurrence } from "./time";
import type {
  CandidateEvaluation,
  CandidateRequirementResult,
  CareRequirement,
  EvidenceItem,
  Occurrence,
  RequirementLedgerEntry,
  WorkerCandidate,
} from "./types";

function isLive(item: EvidenceItem, now: Date): boolean {
  return !item.expiresAt || new Date(item.expiresAt) > now;
}

function fromEvidence(
  requirement: CareRequirement,
  items: EvidenceItem[],
  now: Date,
  what: string,
): CandidateRequirementResult {
  const matching = items.filter((item) => termsMatch(requirement.value, item.name));
  const live = matching.filter((item) => isLive(item, now));
  const verified = live.filter((item) => item.verified);
  // Participant-specific evidence (trained on *this* person's system) is listed first.
  const best =
    verified.find((item) => item.participantSpecific) ??
    verified[0] ??
    live.find((item) => item.participantSpecific) ??
    live[0];

  if (!best) {
    if (matching.length > 0) {
      return {
        requirementId: requirement.id,
        met: "no",
        verified: false,
        evidenceDate: matching[0].evidenceDate,
        note: `Recorded ${what} has expired.`,
      };
    }
    return {
      requirementId: requirement.id,
      met: "unknown",
      verified: false,
      evidenceDate: null,
      note: `No ${what} record mentions this. Unknown is not the same as no.`,
    };
  }

  if (requirement.requireVerified && !best.verified) {
    return {
      requirementId: requirement.id,
      met: "unknown",
      verified: false,
      evidenceDate: best.evidenceDate,
      note: `Declared by the worker or provider, but you asked for verified evidence.`,
    };
  }

  return {
    requirementId: requirement.id,
    met: "yes",
    verified: best.verified,
    evidenceDate: best.evidenceDate,
    note: best.verified
      ? `Verified ${what}${best.participantSpecific ? " specific to you" : ""} (${best.source}).`
      : `Declared ${what} (${best.source}); not independently verified.`,
  };
}

function declaredList(
  requirement: CareRequirement,
  values: string[],
  what: string,
): CandidateRequirementResult {
  const met = values.some((value) => termsMatch(requirement.value, value));
  if (met && requirement.requireVerified) {
    return {
      requirementId: requirement.id,
      met: "unknown",
      verified: false,
      evidenceDate: null,
      note: `Declared ${what} only; you asked for verified evidence.`,
    };
  }
  return {
    requirementId: requirement.id,
    met: met ? "yes" : values.length === 0 ? "unknown" : "no",
    verified: false,
    evidenceDate: null,
    note: met
      ? `Declared ${what}; not independently verified.`
      : values.length === 0
        ? `No ${what} recorded.`
        : `Recorded ${what} does not include this.`,
  };
}

function evaluateRequirement(
  requirement: CareRequirement,
  candidate: WorkerCandidate,
  occurrenceFits: CandidateEvaluation["occurrenceFits"],
  now: Date,
): CandidateRequirementResult {
  switch (requirement.kind) {
    case "worker_screening": {
      const status = candidate.checks.workerScreening;
      const expires = candidate.checks.workerScreeningExpiresAt;
      const expired = expires ? new Date(expires) <= now : false;
      if (status === "verified" && !expired) {
        return {
          requirementId: requirement.id,
          met: "yes",
          verified: true,
          evidenceDate: candidate.checks.workerScreeningVerifiedAt,
          note: "Verified NDIS Worker Screening on record.",
        };
      }
      return {
        requirementId: requirement.id,
        met: status === "expired" || status === "rejected" || expired ? "no" : "unknown",
        verified: false,
        evidenceDate: candidate.checks.workerScreeningVerifiedAt,
        note:
          status === "pending_review"
            ? "Screening is pending review. Pending is never treated as cleared."
            : expired || status === "expired"
              ? "Screening has expired."
              : status === "rejected"
                ? "Screening is not cleared."
                : "No screening evidence is recorded.",
      };
    }
    case "high_intensity":
      return {
        requirementId: requirement.id,
        met: candidate.checks.highIntensityCompetencyVerified ? "yes" : "unknown",
        verified: candidate.checks.highIntensityCompetencyVerified,
        evidenceDate: null,
        note: candidate.checks.highIntensityCompetencyVerified
          ? "Verified high-intensity competency on record. Clinical suitability still needs qualified human review."
          : "No verified high-intensity competency is recorded.",
      };
    case "region":
      return declaredList(requirement, candidate.serviceRegions, "service region");
    case "support_type":
      return declaredList(requirement, candidate.serviceTypes, "support type");
    case "language":
      return declaredList(requirement, candidate.languages, "language");
    case "communication_method":
      return fromEvidence(requirement, candidate.communication, now, "communication capability");
    case "access_skill":
    case "credential":
      return fromEvidence(requirement, candidate.skills, now, "skill or credential");
    case "familiar_worker": {
      const count = candidate.completedShiftsWithParticipant;
      if (count === null) {
        return {
          requirementId: requirement.id,
          met: "unknown",
          verified: false,
          evidenceDate: null,
          note: "Your care history was not read, so this is unknown. You can allow it for this request.",
        };
      }
      return {
        requirementId: requirement.id,
        met: count > 0 ? "yes" : "no",
        verified: count > 0,
        evidenceDate: null,
        note:
          count > 0
            ? `Has supported you before (${count} completed shift${count === 1 ? "" : "s"}).`
            : "Has not supported you before.",
      };
    }
    case "time": {
      if (occurrenceFits.length === 0) {
        return {
          requirementId: requirement.id,
          met: "unknown",
          verified: false,
          evidenceDate: null,
          note: "No time was requested.",
        };
      }
      const fitting = occurrenceFits.filter((fit) => fit.fits).length;
      const noRecords = occurrenceFits.every((fit) => fit.reason === "no_availability_recorded");
      return {
        requirementId: requirement.id,
        met: noRecords ? "unknown" : fitting === occurrenceFits.length ? "yes" : "no",
        verified: false,
        evidenceDate: null,
        note: noRecords
          ? "No availability is recorded, so the time cannot be checked."
          : fitting === occurrenceFits.length
            ? occurrenceFits.length === 1
              ? "Available at the requested time, from recorded availability."
              : `Available for all ${occurrenceFits.length} requested times, from recorded availability.`
            : `Available for ${fitting} of ${occurrenceFits.length} requested times.`,
      };
    }
  }
}

export function evaluateCandidate(params: {
  candidate: WorkerCandidate;
  requirements: CareRequirement[];
  occurrences: Occurrence[];
  flexibilityMinutes: number;
  travelBufferMinutes: number;
  now: Date;
}): CandidateEvaluation {
  const occurrenceFits = params.occurrences.map((occurrence) =>
    fitOccurrence({
      occurrence,
      availability: params.candidate.availability,
      busy: params.candidate.busy,
      flexibilityMinutes: params.flexibilityMinutes,
      travelBufferMinutes: params.travelBufferMinutes,
    }),
  );
  const results = params.requirements.map((requirement) =>
    evaluateRequirement(requirement, params.candidate, occurrenceFits, params.now),
  );

  const blockingRequirements = params.requirements
    .filter((requirement, index) => {
      if (requirement.priority !== "essential") return false;
      const result = results[index];
      if (result.met !== "yes") return true;
      return requirement.requireVerified && !result.verified;
    })
    .map((requirement) => requirement.label);

  const preferredMetCount = params.requirements.filter(
    (requirement, index) =>
      requirement.priority === "preferred" && results[index].met === "yes",
  ).length;

  const earliest = occurrenceFits
    .map((fit) => fit.proposedStartAt)
    .filter((value): value is string => Boolean(value))
    .sort()[0];

  return {
    candidate: params.candidate,
    results,
    occurrenceFits,
    meetsAllEssentials: blockingRequirements.length === 0,
    blockingRequirements,
    preferredMetCount,
    familiar: (params.candidate.completedShiftsWithParticipant ?? 0) > 0,
    earliestProposedStartAt: earliest ?? null,
  };
}

/**
 * Basic platform eligibility that is not a participant requirement:
 * active worker, verified profile, organisation not suspended or rejected.
 */
export function platformExclusionReason(candidate: WorkerCandidate): string | null {
  if (!candidate.active) return "worker_inactive";
  if (candidate.checks.profileVerification !== "verified") return "worker_profile_not_verified";
  const org = candidate.checks.organisationVerification;
  if (org === "suspended" || org === "rejected") return "organisation_not_in_good_standing";
  return null;
}

export function buildRequirementLedger(
  requirements: CareRequirement[],
  shown: CandidateEvaluation[],
): RequirementLedgerEntry[] {
  return requirements.map((requirement, index) => {
    const meeting = shown.filter((evaluation) => evaluation.results[index]?.met === "yes");
    const verified = meeting.filter((evaluation) => evaluation.results[index]?.verified);
    const dates = meeting
      .map((evaluation) => evaluation.results[index]?.evidenceDate)
      .filter((value): value is string => Boolean(value))
      .sort();
    const known = requirement.value.trim().length > 0;
    return {
      requirementId: requirement.id,
      label: requirement.label,
      priority: requirement.priority,
      locked: requirement.locked,
      known,
      optionsMeeting: meeting.length,
      optionsMeetingVerified: verified.length,
      latestEvidenceDate: dates.at(-1) ?? null,
      status: !known
        ? "unknown"
        : verified.length > 0
          ? "met_verified"
          : meeting.length > 0
            ? "met_declared"
            : "not_met",
    };
  });
}
