/**
 * Care check result fixtures (shape of POST /api/intelligence/care-support).
 * Synthetic: names, providers and places are invented.
 */
import type { CareCheckResult } from "../../components/intelligence/care-check/types";

const generatedAt = "2026-12-19T10:05:00.000Z";
const base: Omit<
  CareCheckResult,
  | "readiness"
  | "checks"
  | "decisionsRequired"
  | "hardRequirements"
  | "ordering"
  | "evidenceSummary"
> = {
  generatedAt,
  supportBrief: {
    participantName: null,
    outcome:
      "Get to my physio on Friday with someone who knows how I use my AAC device and doesn't rush me.",
    context: "health",
    region: "Parramatta, NSW",
    desiredStartAt: "2026-12-24T23:00:00.000Z",
    durationMinutes: 120,
    supportTypes: ["Appointment support", "Communication support"],
    communicationPreferences: ["I use AAC", "Give me time to answer"],
    essentialCommunication: ["I use AAC"],
    languages: [],
    accessRequirements: ["Power wheelchair clearance"],
    linkedTransport: "not_sure",
    highIntensitySupportRequested: false,
    backupPreference: "undecided",
    safeguardsForHumanReview: [],
  },
  continuityPlan: {
    beforeSupport: [
      "Share how you communicate with the worker before the day.",
      "Confirm the meeting point.",
    ],
    duringSupport: [
      "Worker checks in when they arrive.",
      "You can stop the support at any time.",
    ],
    ifUnavailable: [
      "We ask you before offering anyone else.",
      "Nobody is swapped in without your yes.",
    ],
  },
  safeguards: [
    "This output is coordination support, not clinical advice or a service decision.",
    "CareOS does not assign, reject or rank workers or providers.",
    "Hard requirements are never relaxed to produce a match.",
  ],
};

export const careCheckReview: CareCheckResult = {
  ...base,
  readiness: "participant_review_required",
  checks: [
    {
      id: "outcome",
      label: "What you want to happen",
      status: "confirmed",
      explanation: "Your outcome is recorded in your own words.",
      evidence: [],
      ledger: { known: true, met: "yes", evidence: "confirmed" },
    },
    {
      id: "support_types",
      label: "Support activities",
      status: "confirmed",
      explanation:
        "3 workers offer appointment support and communication support.",
      evidence: ["worker_profile"],
      ledger: { known: true, met: "yes", evidence: "declared" },
    },
    {
      id: "timing",
      label: "Friday, 10:00 for 2 hours",
      status: "confirmed",
      explanation: "3 workers have availability covering the whole time.",
      evidence: ["worker_availability_record"],
      ledger: { known: true, met: "yes", evidence: "declared" },
    },
    {
      id: "communication",
      label: "Uses AAC (essential)",
      status: "attention",
      explanation:
        "Listed on 3 worker records. Nobody has checked these skills yet.",
      evidence: ["worker_profile"],
      ledger: { known: true, met: "yes", evidence: "declared" },
    },
    {
      id: "access",
      label: "Power wheelchair clearance",
      status: "unknown",
      explanation: "No worker or venue record says anything about this yet.",
      evidence: [],
      ledger: { known: false, met: "unknown", evidence: "unknown" },
    },
    {
      id: "provider_capacity",
      label: "Providers with places",
      status: "confirmed",
      explanation: "2 verified providers have places that week.",
      evidence: ["provider_capacity_record"],
      ledger: { known: true, met: "yes", evidence: "confirmed" },
    },
    {
      id: "transport_dependency",
      label: "Accessible transport",
      status: "unknown",
      explanation: "You haven't said yet whether you need transport for this.",
      evidence: [],
      ledger: { known: false, met: "unknown", evidence: "unknown" },
    },
    {
      id: "exclusions",
      label: "Providers you hid",
      status: "confirmed",
      explanation: "1 provider you hid was left out, as always.",
      evidence: [],
      ledger: { known: true, met: "not_applicable", evidence: "confirmed" },
    },
  ],
  decisionsRequired: [
    "Say whether this support needs accessible transport.",
    "Decide if a listed AAC skill is enough, or ask for it to be checked first.",
  ],
  hardRequirements: {
    applied: [
      "I use AAC",
      "Appointment support",
      "Communication support",
      "Screening recorded",
    ],
  },
  ordering: {
    method: "rotate",
    explanation:
      "Shown in a fair order that changes each day, so nobody is always first. This is not a ranking.",
  },
  searchCoverage: {
    workers: { checked: 41, complete: true },
    providers: { checked: 6, complete: true },
  },
  evidenceSummary: {
    matchingProviderRecords: 6,
    verifiedProviderRecords: 4,
    providerRecordsWithCapacity: 2,
    matchingWorkerRecords: 41,
    workersMeetingHardRequirements: 3,
    workersLeftOutByHardRequirements: 38,
    hiddenProvidersApplied: 1,
    recentCareRequests: 0,
    upcomingCareShifts: 0,
  },
  workerEvidence: [
    {
      workerProfileId: "w1",
      displayName: "Sam Okafor",
      organisationName: "Harbourside Support Co-op",
      declaredCapabilities: {
        serviceTypes: [],
        languages: ["English"],
        communicationCapabilities: ["AAC", "Key word sign"],
      },
    },
    {
      workerProfileId: "w2",
      displayName: "Mai Tran",
      organisationName: "Westside Community Care",
      declaredCapabilities: {
        serviceTypes: [],
        languages: ["English", "Vietnamese"],
        communicationCapabilities: ["AAC"],
      },
    },
    {
      workerProfileId: "w3",
      displayName: "Priya Raman",
      organisationName: "Harbourside Support Co-op",
      declaredCapabilities: {
        serviceTypes: [],
        languages: ["English"],
        communicationCapabilities: ["AAC"],
      },
    },
  ],
};

export const careCheckNoSafeMatch: CareCheckResult = {
  ...base,
  readiness: "no_safe_match",
  supportBrief: {
    ...base.supportBrief,
    outcome:
      "Help with showering three mornings a week from someone who signs Auslan.",
    essentialCommunication: ["Auslan"],
    supportTypes: ["Personal care"],
    region: "Dubbo, NSW",
  },
  checks: [
    {
      id: "outcome",
      label: "What you want to happen",
      status: "confirmed",
      explanation: "Your outcome is recorded in your own words.",
      evidence: [],
      ledger: { known: true, met: "yes", evidence: "confirmed" },
    },
    {
      id: "communication",
      label: "Signs Auslan (essential)",
      status: "attention",
      explanation:
        "None of the 12 worker records list Auslan. Nothing has been relaxed to find a match.",
      evidence: ["worker_profile"],
      ledger: { known: true, met: "no", evidence: "declared" },
    },
    {
      id: "worker_capability",
      label: "Workers meeting every essential",
      status: "attention",
      explanation:
        "12 workers offer personal care in Dubbo; none meets every essential. This is not an assignment or fit ranking.",
      evidence: ["worker_profile"],
      ledger: { known: true, met: "no", evidence: "declared" },
    },
    {
      id: "screening",
      label: "Worker screening",
      status: "attention",
      explanation: "Two records show a clearance that has gone out of date.",
      evidence: ["worker_profile"],
      ledger: { known: true, met: "no", evidence: "stale" },
    },
    {
      id: "register",
      label: "Provider registration",
      status: "attention",
      explanation:
        "Two sources disagree about one provider's registration. A person needs to look.",
      evidence: ["ndis_commission_register"],
      ledger: { known: true, met: "unknown", evidence: "conflict" },
    },
  ],
  decisionsRequired: [
    "Decide whether a person at MapAble can widen the search area with you.",
  ],
  hardRequirements: {
    applied: ["Auslan", "Personal care", "Screening recorded"],
  },
  ordering: {
    method: "rotate",
    explanation: "Shown in a fair order that changes each day.",
  },
  evidenceSummary: {
    matchingProviderRecords: 3,
    verifiedProviderRecords: 3,
    providerRecordsWithCapacity: 1,
    matchingWorkerRecords: 12,
    workersMeetingHardRequirements: 0,
    workersLeftOutByHardRequirements: 12,
    hiddenProvidersApplied: 0,
    recentCareRequests: 0,
    upcomingCareShifts: 0,
  },
  workerEvidence: [],
};
