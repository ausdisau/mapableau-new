import type {
  LedgerEvidence,
  LedgerMet,
} from "@/components/care/evidence/EvidenceMarks";

/** Mirrors the response of POST /api/intelligence/care-support. */
export type ReadinessCheck = {
  id: string;
  label: string;
  status: "confirmed" | "attention" | "unknown";
  explanation: string;
  evidence: string[];
  ledger: { known: boolean; met: LedgerMet; evidence: LedgerEvidence };
};

export type LinkedTransport = "required" | "not_required" | "not_sure";
export type WorkerOrder = "rotate" | "name";

export type Readiness =
  | "needs_information"
  | "no_safe_match"
  | "participant_review_required"
  | "human_coordination_recommended"
  | "ready_for_participant_review";

export type SearchCoverage = { checked: number; complete: boolean };

export type CareCheckResult = {
  generatedAt: string;
  readiness: Readiness;
  supportBrief: {
    participantName: string | null;
    outcome: string;
    context: string;
    region: string | null;
    desiredStartAt: string | null;
    durationMinutes: number | null;
    supportTypes: string[];
    communicationPreferences: string[];
    essentialCommunication: string[];
    languages: string[];
    accessRequirements: string[];
    linkedTransport: LinkedTransport;
    highIntensitySupportRequested: boolean;
    backupPreference: string;
    safeguardsForHumanReview: string[];
  };
  checks: ReadinessCheck[];
  decisionsRequired: string[];
  continuityPlan: {
    beforeSupport: string[];
    duringSupport: string[];
    ifUnavailable: string[];
  };
  hardRequirements: { applied: string[] };
  ordering: { method: WorkerOrder; explanation: string };
  searchCoverage?: { workers: SearchCoverage; providers: SearchCoverage };
  evidenceSummary: Record<string, number>;
  /** First workers who meet every essential, in the participant's chosen order. */
  workerEvidence?: ShownWorker[];
  safeguards: string[];
};

export type ShownWorker = {
  workerProfileId: string;
  displayName: string;
  organisationName: string;
  declaredCapabilities: {
    serviceTypes: string[];
    languages: string[];
    communicationCapabilities: string[];
  };
};

/** The request body the form sends. */
export type CareCheckRequest = {
  goal: string;
  supportContext: string;
  desiredStartAt: string | null;
  durationMinutes: number | null;
  supportTypes: string[];
  communicationPreferences: string[];
  communicationEssential: boolean;
  languages: string[];
  accessRequirements: string[];
  region: string | null;
  linkedTransport: LinkedTransport;
  highIntensitySupportRequested: boolean;
  backupPreference: string;
  includeExistingRecords: boolean;
  workerOrder: WorkerOrder;
};
