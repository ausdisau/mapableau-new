/**
 * Care and Support matching and scheduling — shared types.
 *
 * Rule: intelligence informs, the person decides, deterministic services enforce.
 * Nothing in this module assigns a worker, ranks people with a hidden score,
 * judges funding or eligibility, or gives clinical advice.
 */

export type RequirementPriority = "essential" | "preferred";

export type RequirementKind =
  | "support_type"
  | "communication_method"
  | "language"
  | "access_skill"
  | "credential"
  | "region"
  | "worker_screening"
  | "high_intensity"
  | "familiar_worker"
  | "time";

export type RequirementSource = "participant_input" | "profile" | "platform_rule";

export type CareRequirement = {
  id: string;
  kind: RequirementKind;
  /** The person's own words for the requirement, normalised for matching only. */
  value: string;
  label: string;
  priority: RequirementPriority;
  /** When true, declared-only evidence does not count as met. */
  requireVerified: boolean;
  source: RequirementSource;
  /** Platform rules (screening) cannot be relaxed by anyone. */
  locked: boolean;
};

export type CredentialStatus =
  | "not_provided"
  | "pending_review"
  | "verified"
  | "expired"
  | "rejected";

export type EvidenceItem = {
  name: string;
  verified: boolean;
  /** ISO date the evidence was recorded or verified, if known. */
  evidenceDate: string | null;
  expiresAt: string | null;
  source: string;
  /** Set when the evidence is specific to this participant (e.g. trained on their AAC system). */
  participantSpecific?: boolean;
};

export type WeeklyAvailability = {
  dayOfWeek:
    | "MONDAY"
    | "TUESDAY"
    | "WEDNESDAY"
    | "THURSDAY"
    | "FRIDAY"
    | "SATURDAY"
    | "SUNDAY";
  /** "HH:MM" local to `timezone`. */
  startTime: string;
  endTime: string;
  timezone: string;
};

export type BusyInterval = { startAt: string; endAt: string; reference?: string };

export type WorkerCandidate = {
  workerProfileId: string;
  organisationId: string;
  organisationName: string;
  displayName: string;
  active: boolean;
  serviceTypes: string[];
  serviceRegions: string[];
  languages: string[];
  communication: EvidenceItem[];
  skills: EvidenceItem[];
  checks: {
    profileVerification: CredentialStatus;
    organisationVerification: CredentialStatus | "unverified" | "suspended";
    workerScreening: CredentialStatus;
    workerScreeningExpiresAt: string | null;
    workerScreeningVerifiedAt: string | null;
    highIntensityCompetencyVerified: boolean;
  };
  availability: WeeklyAvailability[];
  busy: BusyInterval[];
  /**
   * Completed shifts with this participant; drives "familiar worker", never a score.
   * Null when the person has not let MapAble read their care history (unknown, not zero).
   */
  completedShiftsWithParticipant: number | null;
};

export type MetState = "yes" | "no" | "unknown";

export type CandidateRequirementResult = {
  requirementId: string;
  met: MetState;
  verified: boolean;
  evidenceDate: string | null;
  note: string;
};

export type Occurrence = {
  id: string;
  /** Requested start (ISO, UTC). */
  startAt: string;
  endAt: string;
};

export type OccurrenceFit = {
  occurrenceId: string;
  fits: boolean;
  /** Start the worker can do, within the person's flexibility. Null when it does not fit. */
  proposedStartAt: string | null;
  proposedEndAt: string | null;
  reason: "fits_requested_time" | "fits_within_flexibility" | "outside_availability" | "conflicts_with_existing_shift" | "no_availability_recorded";
};

export type CandidateEvaluation = {
  candidate: WorkerCandidate;
  results: CandidateRequirementResult[];
  occurrenceFits: OccurrenceFit[];
  meetsAllEssentials: boolean;
  /** Labels of essential requirements not met or unknown. */
  blockingRequirements: string[];
  preferredMetCount: number;
  familiar: boolean;
  earliestProposedStartAt: string | null;
};

export type RequirementLedgerEntry = {
  requirementId: string;
  label: string;
  priority: RequirementPriority;
  locked: boolean;
  /** Do we know the requirement? (stated by the person or in a record they let us read) */
  known: boolean;
  /** How many shown options meet it. "Met" never means "we have the information". */
  optionsMeeting: number;
  /** How many of those meet it on verified evidence. */
  optionsMeetingVerified: number;
  /** Most recent evidence date among options meeting it. */
  latestEvidenceDate: string | null;
  status: "met_verified" | "met_declared" | "not_met" | "unknown";
};

export type OrderingMode =
  | "rotation"
  | "earliest_start"
  | "most_preferences_met"
  | "familiar_first"
  | "name";

export type BackupPreference =
  | "same_worker_only"
  | "known_backup"
  | "verified_provider_pool"
  | "participant_selects_each_time"
  | "undecided";
