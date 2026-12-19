import { z } from "zod";

import { evaluateSafeguardingGate } from "@/lib/ai/platform/policies/safeguarding-gate";
import { HUMAN_HELP_HREF } from "@/lib/ask-mapable/human-handoff";

import {
  buildRequirementLedger,
  evaluateCandidate,
  platformExclusionReason,
} from "./evaluate";
import { ORDERING_EXPLANATIONS, orderOptions } from "./ordering";
import { buildRequirements, careRequirementInputSchema } from "./requirements";
import { buildBackupPlan, planOccurrences } from "./schedule";
import { defaultSharedFields, shareableFieldSchema } from "./sharing";
import { buildOccurrences } from "./time";
import type {
  CandidateEvaluation,
  CareRequirement,
  RequirementLedgerEntry,
  WorkerCandidate,
} from "./types";

export const MAX_OPTIONS_SHOWN = 12;

export const careMatchRequestSchema = z.object({
  /** The person's own words. Echoed back, never executed or used to choose a worker. */
  goal: z.string().trim().min(1).max(3000),
  requirements: z.array(careRequirementInputSchema).max(30).default([]),
  region: z.string().trim().min(2).max(120).nullable().optional(),
  regionPriority: z.enum(["essential", "preferred"]).default("essential"),
  schedule: z
    .object({
      startAt: z.string().datetime(),
      durationMinutes: z.number().int().min(15).max(24 * 60),
      timezone: z.string().trim().min(3).max(64).default("Australia/Sydney"),
      flexibilityMinutes: z.number().int().min(0).max(240).default(0),
      recurrence: z
        .object({
          frequency: z.enum(["weekly", "fortnightly"]),
          count: z.number().int().min(1).max(26),
        })
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
  timePriority: z.enum(["essential", "preferred"]).default("essential"),
  travelBufferMinutes: z.number().int().min(0).max(180).default(30),
  highIntensitySupportRequested: z.boolean().default(false),
  backupPreference: z
    .enum([
      "same_worker_only",
      "known_backup",
      "verified_provider_pool",
      "participant_selects_each_time",
      "undecided",
    ])
    .default("undecided"),
  orderBy: z
    .enum(["rotation", "earliest_start", "most_preferences_met", "familiar_first", "name"])
    .default("rotation"),
  sharedFields: z.array(shareableFieldSchema).max(10).optional(),
  /** Request-scoped consent. Without it, stored records are not read. */
  consentScopes: z.array(z.string().max(64)).max(20).default([]),
});

export type CareMatchRequest = z.infer<typeof careMatchRequestSchema>;

export type CareMatchOption = {
  workerProfileId: string;
  displayName: string;
  organisationId: string;
  organisationName: string;
  familiar: boolean;
  preferredMetCount: number;
  preferredTotal: number;
  earliestProposedStartAt: string | null;
  requirements: Array<{
    requirementId: string;
    label: string;
    priority: "essential" | "preferred";
    met: "yes" | "no" | "unknown";
    verified: boolean;
    evidenceDate: string | null;
    note: string;
  }>;
  occurrenceFits: CandidateEvaluation["occurrenceFits"];
};

export type NoSafeMatch = {
  reasons: Array<{ requirementLabel: string; optionsBlocked: number }>;
  message: string;
  humanSupport: { label: string; href: string; carriesRequirements: true };
};

export type CareMatchResult =
  | {
      kind: "safeguarding_stop";
      message: string;
      humanReview: { category: "safeguarding"; urgency: "urgent"; reason: string };
      yourWordsKept: string;
      humanSupport: { label: string; href: string };
    }
  | {
      kind: "plan";
      generatedAt: string;
      goalInYourWords: string;
      requirements: CareRequirement[];
      ledger: RequirementLedgerEntry[];
      ordering: { mode: CareMatchRequest["orderBy"]; explanation: string; seed: string };
      options: CareMatchOption[];
      totalOptionsMeetingEssentials: number;
      noSafeMatch: NoSafeMatch | null;
      occurrences: ReturnType<typeof planOccurrences>;
      backupPlan: ReturnType<typeof buildBackupPlan>;
      sharing: { defaultFields: string[]; chosenFields: string[] };
      counts: {
        considered: number;
        hiddenByYourChoice: number;
        excludedByPlatformChecks: number;
        blockedByEssentials: number;
      };
      humanSupport: { label: string; href: string };
      safeguards: string[];
    };

const SAFEGUARDS = [
  "MapAble does not assign workers. You choose, and the worker accepts.",
  "There is no hidden score. Options are ordered only the way shown.",
  "Every option shown meets all your essentials. Unknown never counts as met.",
  "This is not a funding, eligibility or clinical decision.",
];

function toOption(
  evaluation: CandidateEvaluation,
  requirements: CareRequirement[],
): CareMatchOption {
  return {
    workerProfileId: evaluation.candidate.workerProfileId,
    displayName: evaluation.candidate.displayName,
    organisationId: evaluation.candidate.organisationId,
    organisationName: evaluation.candidate.organisationName,
    familiar: evaluation.familiar,
    preferredMetCount: evaluation.preferredMetCount,
    preferredTotal: requirements.filter((item) => item.priority === "preferred").length,
    earliestProposedStartAt: evaluation.earliestProposedStartAt,
    requirements: requirements.map((requirement, index) => ({
      ...evaluation.results[index],
      requirementId: requirement.id,
      label: requirement.label,
      priority: requirement.priority,
    })),
    occurrenceFits: evaluation.occurrenceFits,
  };
}

/**
 * Deterministic matching and scheduling. Same inputs and seed give the same output.
 */
export function planCareMatch(params: {
  request: CareMatchRequest;
  candidates: WorkerCandidate[];
  hiddenOrganisationIds: ReadonlySet<string>;
  seed: string;
  now?: Date;
}): CareMatchResult {
  const now = params.now ?? new Date();
  const humanSupport = { label: "Talk to a person", href: HUMAN_HELP_HREF };

  // Safeguarding stop: free text passes the gate before any planning.
  const gate = evaluateSafeguardingGate({
    objective: params.request.goal,
    domains: ["care"],
    traceId: params.seed,
  });
  if (gate.halted) {
    return {
      kind: "safeguarding_stop",
      message: gate.continuationMessage,
      humanReview: {
        category: "safeguarding",
        urgency: "urgent",
        reason: gate.humanReviewItem.reason,
      },
      yourWordsKept: params.request.goal,
      humanSupport,
    };
  }

  const schedule = params.request.schedule ?? null;
  const requirements = buildRequirements({
    requirements: params.request.requirements,
    region: params.request.region ?? null,
    regionPriority: params.request.regionPriority,
    highIntensitySupportRequested: params.request.highIntensitySupportRequested,
    hasSchedule: Boolean(schedule),
    timePriority: params.request.timePriority,
  });
  const occurrences = schedule
    ? buildOccurrences({
        startAt: schedule.startAt,
        durationMinutes: schedule.durationMinutes,
        recurrence: schedule.recurrence ?? null,
      })
    : [];

  let hiddenByYourChoice = 0;
  let excludedByPlatformChecks = 0;
  const evaluations: CandidateEvaluation[] = [];
  for (const candidate of params.candidates) {
    if (params.hiddenOrganisationIds.has(candidate.organisationId)) {
      hiddenByYourChoice += 1;
      continue;
    }
    if (platformExclusionReason(candidate)) {
      excludedByPlatformChecks += 1;
      continue;
    }
    evaluations.push(
      evaluateCandidate({
        candidate,
        requirements,
        occurrences,
        flexibilityMinutes: schedule?.flexibilityMinutes ?? 0,
        travelBufferMinutes: params.request.travelBufferMinutes,
        now,
      }),
    );
  }

  const eligible = evaluations.filter((evaluation) => evaluation.meetsAllEssentials);
  const ordered = orderOptions(eligible, params.request.orderBy, params.seed);
  const shown = ordered.slice(0, MAX_OPTIONS_SHOWN);

  // Per-occurrence view also considers people blocked only by whole-series time.
  const timeRequirement = requirements.find((item) => item.kind === "time");
  const timeLabel =
    timeRequirement && timeRequirement.priority === "essential" ? timeRequirement.label : null;
  const orderedForOccurrences = orderOptions(
    evaluations.filter(
      (evaluation) =>
        evaluation.meetsAllEssentials ||
        evaluation.blockingRequirements.every((label) => label === timeLabel),
    ),
    params.request.orderBy,
    params.seed,
  );

  let noSafeMatch: NoSafeMatch | null = null;
  if (eligible.length === 0) {
    const tally = new Map<string, number>();
    for (const evaluation of evaluations) {
      for (const label of evaluation.blockingRequirements) {
        tally.set(label, (tally.get(label) ?? 0) + 1);
      }
    }
    noSafeMatch = {
      reasons: [...tally.entries()]
        .map(([requirementLabel, optionsBlocked]) => ({ requirementLabel, optionsBlocked }))
        .sort((a, b) => b.optionsBlocked - a.optionsBlocked || a.requirementLabel.localeCompare(b.requirementLabel)),
      message:
        evaluations.length === 0
          ? "No safe match. No worker records could be checked for this request. Your requirements are kept as you set them."
          : "No safe match. Nobody meets every essential you set. Your requirements are kept as you set them; MapAble will not lower them for you.",
      humanSupport: {
        label: "Ask a person at MapAble to look for support with these requirements",
        href: HUMAN_HELP_HREF,
        carriesRequirements: true,
      },
    };
  }

  return {
    kind: "plan",
    generatedAt: now.toISOString(),
    goalInYourWords: params.request.goal,
    requirements,
    ledger: buildRequirementLedger(requirements, shown),
    ordering: {
      mode: params.request.orderBy,
      explanation: ORDERING_EXPLANATIONS[params.request.orderBy],
      seed: params.seed,
    },
    options: shown.map((evaluation) => toOption(evaluation, requirements)),
    totalOptionsMeetingEssentials: eligible.length,
    noSafeMatch,
    occurrences: planOccurrences({
      occurrences,
      ordered: orderedForOccurrences,
      timeRequirementLabel: timeLabel,
    }),
    backupPlan: buildBackupPlan({
      rule: params.request.backupPreference,
      primaryWorkerProfileId: null,
      eligible: ordered,
    }),
    sharing: {
      defaultFields: defaultSharedFields(),
      chosenFields: params.request.sharedFields ?? defaultSharedFields(),
    },
    counts: {
      considered: params.candidates.length,
      hiddenByYourChoice,
      excludedByPlatformChecks,
      blockedByEssentials: evaluations.length - eligible.length,
    },
    humanSupport,
    safeguards: SAFEGUARDS,
  };
}
