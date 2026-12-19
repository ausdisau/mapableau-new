import type {
  BackupPreference,
  CandidateEvaluation,
  Occurrence,
} from "./types";

export type OccurrenceOption = {
  workerProfileId: string;
  displayName: string;
  organisationId: string;
  organisationName: string;
  proposedStartAt: string;
  proposedEndAt: string;
  atRequestedTime: boolean;
  familiar: boolean;
};

export type OccurrencePlan = {
  occurrence: Occurrence;
  /** Workers who meet every essential except (possibly) the whole-series time, and fit this occurrence. */
  options: OccurrenceOption[];
  status: "options_available" | "no_safe_match";
};

/**
 * For each requested time, list workers who meet every non-time essential and
 * fit that occurrence. Lets a person cover a recurring series with more than one
 * worker if they choose; nothing is selected for them.
 */
export function planOccurrences(params: {
  occurrences: Occurrence[];
  /** Evaluations in the person's chosen order. */
  ordered: CandidateEvaluation[];
  timeRequirementLabel: string | null;
}): OccurrencePlan[] {
  return params.occurrences.map((occurrence) => {
    const options: OccurrenceOption[] = [];
    for (const evaluation of params.ordered) {
      const nonTimeBlocking = evaluation.blockingRequirements.filter(
        (label) => label !== params.timeRequirementLabel,
      );
      if (nonTimeBlocking.length > 0) continue;
      const fit = evaluation.occurrenceFits.find((item) => item.occurrenceId === occurrence.id);
      if (!fit?.fits || !fit.proposedStartAt || !fit.proposedEndAt) continue;
      options.push({
        workerProfileId: evaluation.candidate.workerProfileId,
        displayName: evaluation.candidate.displayName,
        organisationId: evaluation.candidate.organisationId,
        organisationName: evaluation.candidate.organisationName,
        proposedStartAt: fit.proposedStartAt,
        proposedEndAt: fit.proposedEndAt,
        atRequestedTime: fit.reason === "fits_requested_time",
        familiar: evaluation.familiar,
      });
    }
    return {
      occurrence,
      options,
      status: options.length > 0 ? "options_available" : "no_safe_match",
    };
  });
}

export type BackupPlan = {
  rule: BackupPreference;
  explanation: string;
  /** Options the rule points to. These are suggestions for the person to approve, never assignments. */
  candidateWorkerProfileIds: string[];
  requiresParticipantChoice: true;
};

const RULE_BEFORE_CHOICE: Record<BackupPreference, string> = {
  same_worker_only:
    "If your worker cancels, nobody else is offered. MapAble tells you and you decide whether to reschedule.",
  known_backup:
    "If your worker cancels, you are asked about someone who has supported you before and meets every essential, if there is one.",
  verified_provider_pool:
    "If your worker cancels, you are shown other verified workers from the same provider who meet every essential.",
  participant_selects_each_time:
    "If your worker cancels, you are shown every option that still meets your essentials and you choose.",
  undecided: "You have not chosen a backup rule yet. If your worker cancels, you will be asked what to do.",
};

export function buildBackupPlan(params: {
  rule: BackupPreference;
  primaryWorkerProfileId: string | null;
  /** Workers who meet every essential, in the person's chosen order. */
  eligible: CandidateEvaluation[];
}): BackupPlan {
  if (params.primaryWorkerProfileId === null) {
    // Before a worker is chosen, describe the rule only: counting backups now
    // would include the person who may become the main worker.
    return {
      rule: params.rule,
      explanation: RULE_BEFORE_CHOICE[params.rule],
      candidateWorkerProfileIds: [],
      requiresParticipantChoice: true,
    };
  }
  const others = params.eligible.filter(
    (evaluation) => evaluation.candidate.workerProfileId !== params.primaryWorkerProfileId,
  );
  const primaryOrg = params.eligible.find(
    (evaluation) => evaluation.candidate.workerProfileId === params.primaryWorkerProfileId,
  )?.candidate.organisationId;

  switch (params.rule) {
    case "same_worker_only":
      return {
        rule: params.rule,
        explanation:
          "If your worker cancels, nobody else is offered. MapAble tells you and you decide whether to reschedule.",
        candidateWorkerProfileIds: [],
        requiresParticipantChoice: true,
      };
    case "known_backup": {
      const known = others.filter((evaluation) => evaluation.familiar);
      return {
        rule: params.rule,
        explanation:
          known.length > 0
            ? `If your worker cancels, you are asked about ${known.length} worker${known.length === 1 ? "" : "s"} who has supported you before and meets every essential.`
            : "You asked for a known backup, but nobody who has supported you before meets every essential for this time. You will be asked what to do.",
        candidateWorkerProfileIds: known.map((evaluation) => evaluation.candidate.workerProfileId),
        requiresParticipantChoice: true,
      };
    }
    case "verified_provider_pool": {
      const pool = others.filter(
        (evaluation) =>
          evaluation.candidate.checks.organisationVerification === "verified" &&
          (!primaryOrg || evaluation.candidate.organisationId === primaryOrg),
      );
      return {
        rule: params.rule,
        explanation:
          pool.length > 0
            ? `If your worker cancels, you are shown ${pool.length} other verified worker${pool.length === 1 ? "" : "s"} from the same provider who meet every essential.`
            : "No other verified worker from the same provider meets every essential. You will be asked what to do.",
        candidateWorkerProfileIds: pool.map((evaluation) => evaluation.candidate.workerProfileId),
        requiresParticipantChoice: true,
      };
    }
    case "participant_selects_each_time":
      return {
        rule: params.rule,
        explanation:
          "If your worker cancels, you are shown every option that still meets your essentials and you choose.",
        candidateWorkerProfileIds: others.map((evaluation) => evaluation.candidate.workerProfileId),
        requiresParticipantChoice: true,
      };
    case "undecided":
    default:
      return {
        rule: "undecided",
        explanation:
          "You have not chosen a backup rule yet. If your worker cancels, you will be asked what to do.",
        candidateWorkerProfileIds: [],
        requiresParticipantChoice: true,
      };
  }
}
