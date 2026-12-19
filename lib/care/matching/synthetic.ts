import type { CareMatchRequest } from "./engine";
import type { WeeklyAvailability, WorkerCandidate } from "./types";

/**
 * Synthetic data only. No real people, providers or records.
 * The first slice from the Care and Support Intelligence brief:
 * Friday dinner with friends, needing a worker who knows the person's AAC
 * system and can support power wheelchair transfers.
 */
export const SYNTHETIC_PARTICIPANT_ID = "synthetic-participant-alex";

const friEvening: WeeklyAvailability = {
  dayOfWeek: "FRIDAY",
  startTime: "16:00",
  endTime: "23:59",
  timezone: "Australia/Sydney",
};

function worker(
  partial: Partial<WorkerCandidate> & Pick<WorkerCandidate, "workerProfileId" | "displayName">,
): WorkerCandidate {
  return {
    organisationId: "synthetic-org-harbour",
    organisationName: "Harbour Community Care (synthetic)",
    active: true,
    serviceTypes: ["Community access", "Personal care"],
    serviceRegions: ["Inner West, NSW"],
    languages: ["English"],
    communication: [],
    skills: [],
    checks: {
      profileVerification: "verified",
      organisationVerification: "verified",
      workerScreening: "verified",
      workerScreeningExpiresAt: "2029-03-01T00:00:00.000Z",
      workerScreeningVerifiedAt: "2026-03-01T00:00:00.000Z",
      highIntensityCompetencyVerified: false,
    },
    availability: [friEvening],
    busy: [],
    completedShiftsWithParticipant: 0,
    ...partial,
  };
}

export function syntheticCandidates(): WorkerCandidate[] {
  return [
    worker({
      workerProfileId: "syn-w-aroha",
      displayName: "Aroha (synthetic)",
      communication: [
        {
          name: "AAC Proloquo2Go",
          verified: true,
          evidenceDate: "2026-09-14T00:00:00.000Z",
          expiresAt: null,
          source: "competency_sign_off",
          participantSpecific: true,
        },
      ],
      skills: [
        { name: "power wheelchair", verified: true, evidenceDate: "2026-08-02T00:00:00.000Z", expiresAt: null, source: "competency_sign_off" },
      ],
      completedShiftsWithParticipant: 6,
    }),
    worker({
      workerProfileId: "syn-w-ben",
      displayName: "Ben (synthetic)",
      communication: [
        { name: "AAC", verified: false, evidenceDate: null, expiresAt: null, source: "worker_profile" },
      ],
      skills: [
        { name: "power wheelchair", verified: true, evidenceDate: "2026-05-20T00:00:00.000Z", expiresAt: null, source: "credential_check" },
      ],
    }),
    worker({
      workerProfileId: "syn-w-chen",
      displayName: "Chen (synthetic)",
      organisationId: "synthetic-org-parramatta",
      organisationName: "Parramatta Supports (synthetic)",
      languages: ["English", "Mandarin"],
      communication: [
        { name: "augmentative and alternative communication", verified: true, evidenceDate: "2026-10-01T00:00:00.000Z", expiresAt: null, source: "credential_check" },
      ],
      skills: [
        { name: "powerchair", verified: true, evidenceDate: "2026-10-01T00:00:00.000Z", expiresAt: null, source: "credential_check" },
      ],
      busy: [{ startAt: "2027-01-08T06:00:00.000Z", endAt: "2027-01-08T07:30:00.000Z", reference: "syn-shift-1" }],
    }),
    worker({
      workerProfileId: "syn-w-dana",
      displayName: "Dana (synthetic)",
      communication: [
        { name: "AAC", verified: true, evidenceDate: "2026-07-07T00:00:00.000Z", expiresAt: null, source: "credential_check" },
      ],
      skills: [
        { name: "power wheelchair", verified: true, evidenceDate: "2026-07-07T00:00:00.000Z", expiresAt: null, source: "credential_check" },
      ],
      checks: {
        profileVerification: "verified",
        organisationVerification: "verified",
        workerScreening: "pending_review",
        workerScreeningExpiresAt: null,
        workerScreeningVerifiedAt: null,
        highIntensityCompetencyVerified: false,
      },
    }),
    worker({
      workerProfileId: "syn-w-eli",
      displayName: "Eli (synthetic)",
      organisationId: "synthetic-org-hidden",
      organisationName: "Provider you hid (synthetic)",
      communication: [
        { name: "AAC", verified: true, evidenceDate: "2026-06-01T00:00:00.000Z", expiresAt: null, source: "credential_check" },
      ],
      skills: [
        { name: "power wheelchair", verified: true, evidenceDate: "2026-06-01T00:00:00.000Z", expiresAt: null, source: "credential_check" },
      ],
    }),
    worker({
      workerProfileId: "syn-w-fatima",
      displayName: "Fatima (synthetic)",
      availability: [{ ...friEvening, startTime: "09:00", endTime: "17:00" }],
      communication: [
        { name: "AAC", verified: true, evidenceDate: "2026-04-11T00:00:00.000Z", expiresAt: null, source: "credential_check" },
      ],
      skills: [
        { name: "power wheelchair", verified: true, evidenceDate: "2026-04-11T00:00:00.000Z", expiresAt: null, source: "credential_check" },
      ],
    }),
  ];
}

export const SYNTHETIC_HIDDEN_ORGANISATION_IDS: ReadonlySet<string> = new Set(["synthetic-org-hidden"]);

/** Friday 8 January 2027, 6:00pm–10:00pm Sydney (UTC+11), weekly for 4 weeks. */
export const SYNTHETIC_FRIDAY_DINNER: CareMatchRequest = {
  goal: "Dinner with my friends on Friday nights. I use my AAC device to talk.",
  requirements: [
    { kind: "communication_method", value: "AAC", priority: "essential", requireVerified: true },
    { kind: "access_skill", value: "power wheelchair", priority: "essential", requireVerified: false },
    { kind: "support_type", value: "Community access", priority: "essential", requireVerified: false },
    { kind: "familiar_worker", value: "known", priority: "preferred", requireVerified: false },
    { kind: "language", value: "Mandarin", priority: "preferred", requireVerified: false },
  ],
  region: "Inner West, NSW",
  regionPriority: "essential",
  schedule: {
    startAt: "2027-01-08T07:00:00.000Z",
    durationMinutes: 240,
    timezone: "Australia/Sydney",
    flexibilityMinutes: 0,
    recurrence: { frequency: "weekly", count: 4 },
  },
  timePriority: "essential",
  travelBufferMinutes: 30,
  highIntensitySupportRequested: false,
  backupPreference: "known_backup",
  orderBy: "rotation",
  consentScopes: [],
};
