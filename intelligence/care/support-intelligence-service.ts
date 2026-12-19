import { z } from "zod";

import type { CurrentUser } from "@/lib/auth/current-user";
import { prisma } from "@/lib/prisma";
import type { EvidenceState } from "@/lib/support-intelligence/types";

import {
  readAllVerifiedProviderCapacity,
  readAllVerifiedWorkerCapabilities,
  type readVerifiedProviderCapacity,
  type readVerifiedWorkerCapabilities,
  type SearchCoverage,
} from "../capacity/live-capacity-service";
import {
  hasSessionConsent,
  type IntelligenceSessionConsentScope,
} from "../consent/session-consent";

import {
  applyWorkerHardFilters,
  dailyRotationSeed,
  orderWorkers,
  rotateBySeed,
  type WorkerExclusionReason,
  type WorkerOrderMethod,
} from "./worker-filters";

export const careSupportIntelligenceRequestSchema = z.object({
  goal: z.string().trim().min(3).max(3000),
  supportContext: z
    .enum(["home", "community", "health", "education", "employment", "other"])
    .default("community"),
  desiredStartAt: z.string().datetime().nullable().optional(),
  durationMinutes: z.number().int().min(15).max(1440).nullable().optional(),
  supportTypes: z.array(z.string().trim().min(1).max(120)).max(12).default([]),
  communicationPreferences: z
    .array(z.string().trim().min(1).max(160))
    .max(12)
    .default([]),
  /** When true, the communication preferences above become hard requirements. */
  communicationEssential: z.boolean().default(false),
  /** Languages every shown worker must list. */
  languages: z.array(z.string().trim().min(1).max(60)).max(6).default([]),
  accessRequirements: z
    .array(z.string().trim().min(1).max(240))
    .max(20)
    .default([]),
  region: z.string().trim().min(2).max(120).nullable().optional(),
  /** Preferred field. Absent means the participant has not said yet. */
  linkedTransport: z.enum(["required", "not_required", "not_sure"]).optional(),
  /** Legacy boolean, still accepted from older clients. */
  linkedTransportRequired: z.boolean().optional(),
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
  /** Existing Care records are read only after this explicit, per-request opt-in. */
  includeExistingRecords: z.boolean().default(false),
  /** Display order chosen by the participant; "rotate" is the fair default. */
  workerOrder: z.enum(["rotate", "name"]).default("rotate"),
});

export type CareSupportIntelligenceRequest = z.infer<
  typeof careSupportIntelligenceRequestSchema
>;

export type LinkedTransport = "required" | "not_required" | "not_sure";

export function resolveLinkedTransport(
  request: Pick<CareSupportIntelligenceRequest, "linkedTransport" | "linkedTransportRequired">,
): LinkedTransport {
  if (request.linkedTransport) return request.linkedTransport;
  if (request.linkedTransportRequired === true) return "required";
  if (request.linkedTransportRequired === false) return "not_required";
  return "not_sure";
}

/**
 * Three separate answers per requirement, so "we have the information" never
 * reads as "an option meets it". Evidence uses Support Intelligence's states.
 */
export type ReadinessLedger = {
  known: boolean;
  met: "yes" | "no" | "unknown" | "not_applicable";
  evidence: EvidenceState;
};

export type SupportReadinessCheck = {
  id: string;
  label: string;
  /** Derived from the ledger: confirmed = known and met; unknown = not known. */
  status: "confirmed" | "attention" | "unknown";
  explanation: string;
  evidence: string[];
  ledger: ReadinessLedger;
};

export type SupportReadiness =
  | "human_coordination_recommended"
  | "needs_information"
  | "no_safe_match"
  | "participant_review_required"
  | "ready_for_participant_review";

type ExistingSupportRecords = {
  participantName: string | null;
  homeRegion: string | null;
  preferences: string[];
  accessNeeds: string[];
  safeguards: string[];
  recentRequests: Array<{
    id: string;
    title: string;
    status: string;
    preferredDate: Date | null;
    linkedTransportRequired: boolean;
  }>;
  upcomingShifts: Array<{
    id: string;
    status: string;
    startAt: Date;
    workerProfileId: string | null;
    organisationId: string;
  }>;
  /** Provider organisations the participant has hidden; always applied. */
  hiddenOrganisationIds?: string[];
};

type CapacityEvidence = {
  providers: Awaited<ReturnType<typeof readVerifiedProviderCapacity>>;
  workers: Awaited<ReturnType<typeof readVerifiedWorkerCapabilities>>;
  /** How much of each search was checked; absent means it was complete. */
  coverage?: { providers?: SearchCoverage; workers?: SearchCoverage };
};

const EXCLUSION_LABELS: Record<WorkerExclusionReason, string> = {
  service_not_offered: "a requested support activity not offered",
  not_verified: "not MapAble verified",
  screening_not_verified: "no verified worker screening",
  high_intensity_not_verified: "no verified high-intensity competency",
  communication_not_listed: "an essential communication need not listed",
  language_not_listed: "a required language not listed",
  hidden_provider: "a provider you hid",
  not_available_at_requested_time: "not available at the requested time",
};

function stringValues(value: unknown): string[] {
  if (typeof value === "string" && value.trim()) return [value.trim()];
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  }
  if (value && typeof value === "object") {
    return Object.entries(value)
      .filter(([, item]) => item === true || typeof item === "string")
      .map(([key, item]) => (typeof item === "string" ? `${key}: ${item}` : key));
  }
  return [];
}

function unique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function statusFromLedger(ledger: ReadinessLedger): SupportReadinessCheck["status"] {
  if (!ledger.known) return "unknown";
  if (ledger.met === "yes" || ledger.met === "not_applicable") return "confirmed";
  return "attention";
}

function check(params: Omit<SupportReadinessCheck, "status">): SupportReadinessCheck {
  return { ...params, status: statusFromLedger(params.ledger) };
}

function describeExclusions(counts: Partial<Record<WorkerExclusionReason, number>>): string {
  const parts = (Object.entries(counts) as Array<[WorkerExclusionReason, number]>)
    .filter(([, count]) => count > 0)
    .map(([reason, count]) => `${count} ${EXCLUSION_LABELS[reason]}`);
  return parts.length > 0 ? ` Left out: ${parts.join("; ")}.` : "";
}

export function analyseSupportReadiness(params: {
  request: CareSupportIntelligenceRequest;
  records: ExistingSupportRecords;
  capacity: CapacityEvidence;
  /** Seeds the daily rotation; defaults to an anonymous seed. */
  participantId?: string;
  now?: Date;
}) {
  const { request, records } = params;
  const now = params.now ?? new Date();
  const linkedTransport = resolveLinkedTransport(request);
  const hiddenOrganisationIds = records.hiddenOrganisationIds ?? [];
  const hidden = new Set(hiddenOrganisationIds);
  const requestedRegion = request.region ?? records.homeRegion;
  const communicationPreferences = unique([
    ...request.communicationPreferences,
    ...records.preferences.filter((item) =>
      /communicat|contact|language|format|auslan|aac/i.test(item),
    ),
  ]);
  const essentialCommunication = request.communicationEssential
    ? unique(request.communicationPreferences)
    : [];
  const languages = unique(request.languages);
  const accessRequirements = unique([...request.accessRequirements, ...records.accessNeeds]);

  const seed = dailyRotationSeed(params.participantId ?? "anonymous", now);
  const providers = rotateBySeed(
    params.capacity.providers.filter((provider) => !hidden.has(provider.organisationId)),
    (provider) => provider.organisationId,
    seed,
  );
  const providersWithCapacity = providers.filter((provider) =>
    provider.capacity.some((block) => block.remainingCapacity > 0),
  );

  const filtered = applyWorkerHardFilters(params.capacity.workers, {
    serviceTypes: request.supportTypes,
    essentialCommunication,
    languages,
    highIntensityRequired: request.highIntensitySupportRequested,
    hiddenOrganisationIds,
    desiredStartAt: request.desiredStartAt ?? null,
    durationMinutes: request.durationMinutes ?? null,
  });
  const candidateCount = params.capacity.workers.length;
  const passedCount = filtered.passed.length;
  const workerSearch = params.capacity.coverage?.workers ?? {
    checked: candidateCount,
    complete: true,
  };
  const providerSearch = params.capacity.coverage?.providers ?? {
    checked: params.capacity.providers.length,
    complete: true,
  };
  const exclusionText = describeExclusions(filtered.excludedCounts);
  const ordered = orderWorkers(filtered.passed, request.workerOrder as WorkerOrderMethod, seed);

  // Wording for "none passed" that stays true when the search stopped early.
  const noWorkerRecord = workerSearch.complete
    ? "No worker record"
    : "None of the worker records checked";

  const metFromWorkers = (excludedBy?: WorkerExclusionReason): ReadinessLedger["met"] => {
    if (passedCount > 0) return "yes";
    if (candidateCount === 0) return "unknown";
    // A partial search cannot show that nobody meets the requirement.
    if (!workerSearch.complete) return "unknown";
    if (excludedBy && !filtered.excludedCounts[excludedBy]) return "unknown";
    return "no";
  };

  const timingKnown = Boolean(request.desiredStartAt && request.durationMinutes);
  const checks: SupportReadinessCheck[] = [
    check({
      id: "outcome",
      label: "Participant outcome",
      explanation:
        "The support brief starts with the participant's stated outcome, not a provider-selected task list.",
      evidence: ["participant_input"],
      ledger: {
        known: request.goal.trim().length >= 3,
        met: "not_applicable",
        evidence: "declared",
      },
    }),
    check({
      id: "support_types",
      label: "Requested support activities",
      explanation:
        request.supportTypes.length > 0
          ? `${request.supportTypes.length} support activity or capability area is recorded. Shown workers offer every one of them.`
          : "The participant still needs to describe the support activities or capability areas required.",
      evidence: request.supportTypes.length > 0 ? ["participant_input"] : [],
      ledger: {
        known: request.supportTypes.length > 0,
        met: request.supportTypes.length > 0 ? metFromWorkers("service_not_offered") : "unknown",
        evidence: request.supportTypes.length > 0 ? "declared" : "unknown",
      },
    }),
    check({
      id: "timing",
      label: "Timing and duration",
      explanation: !timingKnown
        ? "A start time or duration is missing, so availability cannot be checked against worker records."
        : passedCount > 0
          ? `${passedCount} worker record has an availability window covering the whole requested period. Availability still needs direct confirmation.`
          : `${noWorkerRecord} has an availability window covering the whole requested period.`,
      evidence: timingKnown ? ["participant_input", "worker_availability_record"] : [],
      ledger: {
        known: timingKnown,
        met: timingKnown ? metFromWorkers("not_available_at_requested_time") : "unknown",
        evidence: timingKnown ? "declared" : "unknown",
      },
    }),
    check({
      id: "communication",
      label: "Communication preferences",
      explanation:
        communicationPreferences.length === 0
          ? "No communication preference is available. Ask the participant rather than assuming spoken communication."
          : essentialCommunication.length > 0
            ? passedCount > 0
              ? "Your essential communication needs are listed by every shown worker. Worker listings are self-declared; confirm before the first shift."
              : `${noWorkerRecord} lists every essential communication need. Nothing has been relaxed to find a match.`
            : "Communication preferences are recorded but were not marked essential, so they were not checked against worker records.",
      evidence: communicationPreferences.length > 0 ? ["participant_input_or_profile"] : [],
      ledger: {
        known: communicationPreferences.length > 0,
        met:
          essentialCommunication.length > 0
            ? metFromWorkers("communication_not_listed")
            : "unknown",
        evidence: communicationPreferences.length > 0 ? "declared" : "unknown",
      },
    }),
    check({
      id: "access",
      label: "Access requirements",
      explanation:
        accessRequirements.length > 0
          ? "Access requirements are recorded, but no worker or provider record says whether they can be met. Confirm each one directly."
          : "No access requirement is recorded. This means unknown, not that no adjustment is needed.",
      evidence: accessRequirements.length > 0 ? ["participant_input_or_care_access_need"] : [],
      ledger: {
        known: accessRequirements.length > 0,
        met: "unknown",
        evidence: accessRequirements.length > 0 ? "declared" : "unknown",
      },
    }),
    check({
      id: "provider_capacity",
      label: "Provider capacity evidence",
      explanation:
        providersWithCapacity.length > 0
          ? `${providersWithCapacity.length} provider record has explicit remaining capacity in the selected window. Capacity still requires direct confirmation.`
          : providers.length > 0
            ? "Provider records were found, but no explicit remaining-capacity block is recorded."
            : "No matching live provider-capacity record was found.",
      evidence: providersWithCapacity.map((provider) => `provider_capacity:${provider.organisationId}`),
      ledger: {
        known: providers.length > 0,
        met:
          providersWithCapacity.length > 0
            ? "yes"
            : providers.length > 0 && providerSearch.complete
              ? "no"
              : "unknown",
        evidence: providers.length > 0 ? "declared" : "unknown",
      },
    }),
    check({
      id: "worker_capability",
      label: "Worker capability evidence",
      explanation:
        candidateCount === 0
          ? "No worker record matched the region and support activities."
          : `${passedCount} of ${candidateCount} worker records meet every hard requirement, including MapAble verification and verified screening.${exclusionText} This is not an assignment or fit ranking.`,
      evidence: ordered.workers.map((worker) => `worker_profile:${worker.workerProfileId}`),
      ledger: {
        known: candidateCount > 0,
        met: metFromWorkers(),
        // MapAble-recorded checks are declarations, not live screening confirmations.
        evidence: candidateCount > 0 ? "declared" : "unknown",
      },
    }),
  ];

  if (languages.length > 0) {
    checks.push(
      check({
        id: "language",
        label: "Required languages",
        explanation:
          passedCount > 0
            ? `Every shown worker lists ${languages.join(", ")}.`
            : `${noWorkerRecord} lists ${languages.join(", ")}. Nothing has been relaxed to find a match.`,
        evidence: ["participant_input"],
        ledger: {
          known: true,
          met: metFromWorkers("language_not_listed"),
          evidence: "declared",
        },
      }),
    );
  }

  if (request.highIntensitySupportRequested) {
    checks.push(
      check({
        id: "high_intensity",
        label: "High-intensity competency evidence",
        explanation:
          passedCount > 0
            ? `${passedCount} shown worker record includes explicit high-intensity competency evidence. Clinical suitability and the support plan still require qualified human review.`
            : "High-intensity support was requested, but no matching verified competency record was found. Route this to a qualified human coordinator and provider.",
        evidence: ordered.workers.map(
          (worker) => `high_intensity_verified:${worker.workerProfileId}`,
        ),
        ledger: {
          known: true,
          met: passedCount > 0 ? "yes" : workerSearch.complete ? "no" : "unknown",
          evidence: passedCount > 0 ? "declared" : "unknown",
        },
      }),
    );
  }

  if (linkedTransport !== "not_required") {
    checks.push(
      check({
        id: "transport_dependency",
        label: "Linked accessible transport",
        explanation:
          linkedTransport === "required"
            ? "Transport is a declared dependency. A separate accessible transport request and confirmed timing are required before the support plan is operationally ready."
            : "It is not yet known whether this support needs accessible transport.",
        evidence: linkedTransport === "required" ? ["participant_input"] : [],
        ledger: {
          known: linkedTransport === "required",
          met: "unknown",
          evidence: linkedTransport === "required" ? "declared" : "unknown",
        },
      }),
    );
  }

  if (!workerSearch.complete || !providerSearch.complete) {
    const partial = [
      ...(!workerSearch.complete ? [`the first ${workerSearch.checked} worker records`] : []),
      ...(!providerSearch.complete ? [`the first ${providerSearch.checked} provider records`] : []),
    ];
    checks.push(
      check({
        id: "search_coverage",
        label: "Search coverage",
        explanation: `More records matched than one request can check. Only ${partial.join(" and ")} were checked, so someone suitable may not be shown. Narrow the region, support activities or time so every record is checked.`,
        evidence: [],
        ledger: { known: false, met: "unknown", evidence: "unknown" },
      }),
    );
  }

  if (hiddenOrganisationIds.length > 0) {
    checks.push(
      check({
        id: "exclusions",
        label: "Providers you hid",
        explanation: `${hiddenOrganisationIds.length} provider you hid was left out of every result.`,
        evidence: ["participant_hidden_providers"],
        ledger: { known: true, met: "not_applicable", evidence: "declared" },
      }),
    );
  }

  const unknownCount = checks.filter((item) => item.status === "unknown").length;
  const attentionCount = checks.filter((item) => item.status === "attention").length;
  // Missing information can only add filters, never add matches, so when worker
  // records exist and all fail a hard requirement the answer is already "no safe match".
  const readiness: SupportReadiness =
    request.highIntensitySupportRequested && passedCount === 0
      ? "human_coordination_recommended"
      : candidateCount > 0 && passedCount === 0 && workerSearch.complete
        ? "no_safe_match"
        : unknownCount > 0
          ? "needs_information"
          : passedCount === 0
            ? "no_safe_match"
            : attentionCount > 0
              ? "participant_review_required"
              : "ready_for_participant_review";

  const decisionsRequired = [
    ...(request.supportTypes.length === 0
      ? ["Describe the support activities or capabilities required."]
      : []),
    ...(!request.desiredStartAt ? ["Choose a preferred support date and start time."] : []),
    ...(!request.durationMinutes ? ["Choose an expected support duration."] : []),
    ...(communicationPreferences.length === 0
      ? ["Confirm how workers should communicate with the participant."]
      : []),
    ...(request.backupPreference === "undecided"
      ? ["Choose what should happen if the preferred worker is unavailable."]
      : []),
    ...(linkedTransport === "required"
      ? ["Review and confirm a separate accessible transport arrangement."]
      : []),
    ...(linkedTransport === "not_sure"
      ? ["Say whether this support needs accessible transport."]
      : []),
    ...(accessRequirements.length > 0
      ? ["Confirm each access requirement directly with any worker or provider you consider."]
      : []),
    ...(request.highIntensitySupportRequested && passedCount === 0
      ? ["Ask a qualified coordinator to verify competency and support-plan requirements."]
      : []),
    ...(!workerSearch.complete || !providerSearch.complete
      ? ["Narrow the region, support activities or time so every matching record can be checked."]
      : []),
    ...(readiness === "no_safe_match"
      ? [
          "No worker record meets every essential requirement. Keep your requirements and talk to a person at MapAble, or change one yourself.",
        ]
      : []),
  ];

  return {
    generatedAt: now.toISOString(),
    readiness,
    supportBrief: {
      participantName: records.participantName,
      outcome: request.goal,
      context: request.supportContext,
      region: requestedRegion,
      desiredStartAt: request.desiredStartAt ?? null,
      durationMinutes: request.durationMinutes ?? null,
      supportTypes: request.supportTypes,
      communicationPreferences,
      essentialCommunication,
      languages,
      accessRequirements,
      linkedTransport,
      linkedTransportRequired: linkedTransport === "required",
      highIntensitySupportRequested: request.highIntensitySupportRequested,
      backupPreference: request.backupPreference,
      safeguardsForHumanReview: records.safeguards,
    },
    checks,
    decisionsRequired,
    continuityPlan: {
      beforeSupport: [
        "Confirm the participant-approved task and preference summary.",
        "Confirm worker credentials and current availability using source records.",
        ...(linkedTransport === "required"
          ? ["Confirm transport pickup, arrival buffer and return arrangements."]
          : []),
      ],
      duringSupport: [
        "Follow the participant's communication preferences and supported decision-making choices.",
        "Record material changes without rewriting the participant's stated outcome.",
      ],
      ifUnavailable: [
        request.backupPreference === "same_worker_only"
          ? "Contact the participant before offering any different worker."
          : request.backupPreference === "known_backup"
            ? "Check the participant's known backup worker first."
            : request.backupPreference === "verified_provider_pool"
              ? "Prepare verified provider-pool options for participant selection."
              : request.backupPreference === "participant_selects_each_time"
                ? "Ask the participant to select from available verified options."
                : "Ask the participant how they want backup support handled.",
        "Do not cancel linked transport or appointments without participant instruction.",
      ],
    },
    hardRequirements: {
      applied: [
        "MapAble verification",
        "verified worker screening",
        ...(request.supportTypes.length > 0 ? ["every requested support activity"] : []),
        ...(essentialCommunication.length > 0 ? ["essential communication needs"] : []),
        ...(languages.length > 0 ? ["required languages"] : []),
        ...(filtered.timeChecked ? ["availability for the whole requested period"] : []),
        ...(request.highIntensitySupportRequested ? ["high-intensity competency"] : []),
        ...(hiddenOrganisationIds.length > 0 ? ["providers you hid left out"] : []),
      ],
      excludedCounts: filtered.excludedCounts,
    },
    ordering: ordered.ordering,
    searchCoverage: { workers: workerSearch, providers: providerSearch },
    evidenceSummary: {
      matchingProviderRecords: providers.length,
      verifiedProviderRecords: providers.filter(
        (provider) => provider.evidence.organisationVerification === "verified",
      ).length,
      providerRecordsWithCapacity: providersWithCapacity.length,
      matchingWorkerRecords: candidateCount,
      workersMeetingHardRequirements: passedCount,
      workersLeftOutByHardRequirements: filtered.excluded.length,
      hiddenProvidersApplied: hiddenOrganisationIds.length,
      recentCareRequests: records.recentRequests.length,
      upcomingCareShifts: records.upcomingShifts.length,
    },
    providerEvidence: providers.slice(0, 8),
    workerEvidence: ordered.workers.slice(0, 8),
    existingRecords: {
      recentRequests: records.recentRequests,
      upcomingShifts: records.upcomingShifts,
    },
    safeguards: [
      "This output is coordination support, not clinical advice or a service decision.",
      "CareOS does not assign, reject or rank workers or providers.",
      "Hard requirements are never relaxed to produce a match.",
      "Worker order is a display choice, not a recommendation.",
      "Unknown information remains labelled unknown.",
      "The participant must review information before it is shared or used for a booking.",
    ],
  };
}

const EMPTY_RECORDS: ExistingSupportRecords = {
  participantName: null,
  homeRegion: null,
  preferences: [],
  accessNeeds: [],
  safeguards: [],
  recentRequests: [],
  upcomingShifts: [],
};

async function readHiddenOrganisationIds(participantId: string): Promise<string[]> {
  const rows = await prisma.participantHiddenProvider.findMany({
    where: { participantId },
    select: { providerOrgId: true },
  });
  return rows.map((row) => row.providerOrgId);
}

async function readExistingSupportRecords(
  participantId: string,
  canReadRecords: boolean,
): Promise<ExistingSupportRecords> {
  // Exclusions protect the participant and disclose nothing, so they always apply.
  const hiddenOrganisationIds = await readHiddenOrganisationIds(participantId);
  if (!canReadRecords) {
    return { ...EMPTY_RECORDS, hiddenOrganisationIds };
  }

  const now = new Date();
  const [profile, preferences, accessNeeds, safeguards, recentRequests, upcomingShifts] =
    await Promise.all([
      prisma.participantProfile.findUnique({
        where: { userId: participantId },
        select: {
          displayName: true,
          preferredName: true,
          homeSuburb: true,
          homeState: true,
        },
      }),
      prisma.careParticipantPreference.findMany({
        where: { participantId },
        orderBy: { updatedAt: "desc" },
        take: 30,
        select: { preferenceKey: true, value: true },
      }),
      prisma.careAccessNeed.findMany({
        where: { participantId, active: true },
        orderBy: { createdAt: "desc" },
        take: 30,
        select: { category: true, summary: true, details: true },
      }),
      prisma.careLivingAloneSafeguard.findMany({
        where: { participantId, active: true },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: { safeguardType: true, checklist: true },
      }),
      prisma.careRequest.findMany({
        where: { participantId },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          title: true,
          status: true,
          preferredDate: true,
          linkedTransportRequired: true,
        },
      }),
      prisma.careShift.findMany({
        where: { participantId, startAt: { gte: now } },
        orderBy: { startAt: "asc" },
        take: 10,
        select: {
          id: true,
          status: true,
          startAt: true,
          workerProfileId: true,
          organisationId: true,
        },
      }),
    ]);

  return {
    participantName: profile?.preferredName ?? profile?.displayName ?? null,
    homeRegion: [profile?.homeSuburb, profile?.homeState].filter(Boolean).join(", ") || null,
    preferences: unique(
      preferences.flatMap((preference) => [
        preference.preferenceKey,
        ...stringValues(preference.value),
      ]),
    ),
    accessNeeds: unique(
      accessNeeds.flatMap((need) => [`${need.category}: ${need.summary}`, ...stringValues(need.details)]),
    ),
    safeguards: unique(
      safeguards.flatMap((safeguard) => [safeguard.safeguardType, ...stringValues(safeguard.checklist)]),
    ),
    recentRequests,
    upcomingShifts,
    hiddenOrganisationIds,
  };
}

/** Request-scoped consent needed before existing Care records are read. */
export const CARE_RECORDS_CONSENT: readonly IntelligenceSessionConsentScope[] = [
  "care.summary",
  "profile.accessibility",
];

export async function buildCareSupportIntelligence(params: {
  user: CurrentUser;
  request: CareSupportIntelligenceRequest;
  consentScopes: ReadonlySet<IntelligenceSessionConsentScope>;
}) {
  const canReadRecords =
    params.request.includeExistingRecords &&
    hasSessionConsent(params.consentScopes, CARE_RECORDS_CONSENT);
  const records = await readExistingSupportRecords(params.user.id, canReadRecords);
  const region = params.request.region ?? records.homeRegion ?? undefined;
  const desiredStart = params.request.desiredStartAt
    ? new Date(params.request.desiredStartAt)
    : undefined;
  // Every matching record is read in id order, page by page, so neither name nor
  // query position decides who is considered. Hidden providers never use a slot.
  const [providers, workers] = await Promise.all([
    readAllVerifiedProviderCapacity({
      region,
      serviceType: params.request.supportTypes[0],
      days: 30,
      excludedOrganisationIds: records.hiddenOrganisationIds,
    }),
    readAllVerifiedWorkerCapabilities({
      region,
      serviceTypesAll: params.request.supportTypes,
      highIntensityRequired: params.request.highIntensitySupportRequested,
      excludedOrganisationIds: records.hiddenOrganisationIds,
      availableAt: desiredStart,
    }),
  ]);

  return analyseSupportReadiness({
    request: params.request,
    records,
    capacity: {
      providers: providers.items,
      workers: workers.items,
      coverage: { providers: providers.coverage, workers: workers.coverage },
    },
    participantId: params.user.id,
  });
}
