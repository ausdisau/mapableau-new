import { prisma } from "@/lib/prisma";

import type { CredentialStatus, EvidenceItem, Occurrence, WorkerCandidate } from "./types";

const CANDIDATE_LIMIT = 100;
const ACTIVE_SHIFT_STATUSES = [
  "scheduled",
  "worker_assigned",
  "confirmed",
  "worker_en_route",
  "checked_in",
  "in_progress",
] as const;
const COMPLETED_SHIFT_STATUSES = ["completed", "approved", "checked_out"] as const;

function asCredentialStatus(value: string | null | undefined): CredentialStatus {
  switch (value) {
    case "verified":
    case "pending_review":
    case "expired":
    case "rejected":
    case "not_provided":
      return value;
    default:
      return "not_provided";
  }
}

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

/** communicationCapabilities is free-form JSON: accept strings or {name|label, verified}. */
function declaredCommunication(value: unknown): EvidenceItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): EvidenceItem[] => {
    if (typeof item === "string" && item.trim()) {
      return [{ name: item.trim(), verified: false, evidenceDate: null, expiresAt: null, source: "worker_profile" }];
    }
    if (item && typeof item === "object") {
      const record = item as Record<string, unknown>;
      const name = typeof record.name === "string" ? record.name : typeof record.label === "string" ? record.label : null;
      if (!name) return [];
      // Self-declared JSON is never treated as verified, whatever it says.
      return [{ name, verified: false, evidenceDate: null, expiresAt: null, source: "worker_profile" }];
    }
    return [];
  });
}

export async function readHiddenOrganisationIds(participantId: string): Promise<Set<string>> {
  const rows = await prisma.participantHiddenProvider.findMany({
    where: { participantId },
    select: { providerOrgId: true },
  });
  return new Set(rows.map((row) => row.providerOrgId));
}

/**
 * Loads worker candidates with the evidence the deterministic engine needs.
 * Region narrows the query only when the person made region essential.
 */
export async function loadWorkerCandidates(params: {
  participantId: string;
  region: string | null;
  regionEssential: boolean;
  occurrences: Occurrence[];
  /** Request-scoped consent to read the person's care history (familiar workers). */
  includeCareHistory: boolean;
  now?: Date;
}): Promise<WorkerCandidate[]> {
  const now = params.now ?? new Date();
  const first = params.occurrences[0]?.startAt;
  const last = params.occurrences.at(-1)?.endAt;
  const busyFrom = first ? new Date(new Date(first).getTime() - 86_400_000) : now;
  const busyTo = last ? new Date(new Date(last).getTime() + 86_400_000) : now;

  const workers = await prisma.workerProfile.findMany({
    where: {
      active: true,
      ...(params.region && params.regionEssential
        ? { serviceRegions: { has: params.region } }
        : {}),
    },
    // Stable order for the query only; the engine re-orders as the person chooses.
    orderBy: { id: "asc" },
    take: CANDIDATE_LIMIT,
    select: {
      id: true,
      organisationId: true,
      displayName: true,
      active: true,
      serviceTypes: true,
      serviceRegions: true,
      languages: true,
      communicationCapabilities: true,
      verificationStatus: true,
      workerScreeningStatus: true,
      highIntensityCompetencyVerified: true,
      organisation: { select: { name: true, verificationStatus: true, status: true } },
      availabilityWindows: {
        where: {
          active: true,
          effectiveFrom: { lte: busyTo },
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: busyFrom } }],
        },
        select: { dayOfWeek: true, startTime: true, endTime: true, timezone: true },
      },
      credentialEvidence: {
        where: { revokedAt: null },
        select: {
          credentialType: true,
          verificationStatus: true,
          issuedAt: true,
          expiresAt: true,
          updatedAt: true,
          source: true,
        },
      },
      competencyEvidence: {
        where: {
          revokedAt: null,
          OR: [
            { participantId: null },
            ...(params.includeCareHistory ? [{ participantId: params.participantId }] : []),
          ],
        },
        select: {
          competencyType: true,
          verificationStatus: true,
          effectiveAt: true,
          expiresAt: true,
          participantId: true,
          source: true,
        },
      },
      careShifts: {
        where: {
          OR: [
            {
              startAt: { lt: busyTo },
              endAt: { gt: busyFrom },
              status: { in: [...ACTIVE_SHIFT_STATUSES] },
            },
            ...(params.includeCareHistory
              ? [
                  {
                    participantId: params.participantId,
                    status: { in: [...COMPLETED_SHIFT_STATUSES] },
                  },
                ]
              : []),
          ],
        },
        select: { id: true, startAt: true, endAt: true, status: true, participantId: true },
      },
    },
  });

  return workers.map((worker): WorkerCandidate => {
    const screening = worker.credentialEvidence.find(
      (item) => item.credentialType === "ndis_worker_screening" && item.verificationStatus === "verified",
    );
    const orgStatus = worker.organisation.status === "active" ? worker.organisation.verificationStatus : "suspended";
    const competency: EvidenceItem[] = worker.competencyEvidence.map((item) => ({
      name: item.competencyType.replace(/_/g, " "),
      verified: item.verificationStatus === "verified",
      evidenceDate: iso(item.effectiveAt),
      expiresAt: iso(item.expiresAt),
      source: item.source,
      participantSpecific: item.participantId === params.participantId,
    }));
    const credentials: EvidenceItem[] = worker.credentialEvidence.map((item) => ({
      name: item.credentialType.replace(/_/g, " "),
      verified: item.verificationStatus === "verified",
      evidenceDate: iso(item.updatedAt ?? item.issuedAt),
      expiresAt: iso(item.expiresAt),
      source: item.source,
    }));
    const communicationEvidence = [...competency, ...credentials].filter((item) =>
      /\b(aac|auslan|sign|communication|easy read|makaton|interpret)/i.test(item.name),
    );

    return {
      workerProfileId: worker.id,
      organisationId: worker.organisationId,
      organisationName: worker.organisation.name,
      displayName: worker.displayName,
      active: worker.active,
      serviceTypes: worker.serviceTypes,
      serviceRegions: worker.serviceRegions,
      languages: worker.languages,
      communication: [...communicationEvidence, ...declaredCommunication(worker.communicationCapabilities)],
      skills: [...competency, ...credentials],
      checks: {
        profileVerification: asCredentialStatus(worker.verificationStatus),
        organisationVerification:
          orgStatus === "suspended" || orgStatus === "rejected"
            ? orgStatus
            : orgStatus === "verified"
              ? "verified"
              : "unverified",
        workerScreening: asCredentialStatus(worker.workerScreeningStatus),
        workerScreeningExpiresAt: iso(screening?.expiresAt),
        workerScreeningVerifiedAt: iso(screening?.updatedAt ?? screening?.issuedAt),
        highIntensityCompetencyVerified: worker.highIntensityCompetencyVerified,
      },
      availability: worker.availabilityWindows.map((window) => ({
        dayOfWeek: window.dayOfWeek,
        startTime: window.startTime,
        endTime: window.endTime,
        timezone: window.timezone,
      })),
      busy: worker.careShifts
        .filter((shift) => (ACTIVE_SHIFT_STATUSES as readonly string[]).includes(shift.status))
        .map((shift) => ({ startAt: shift.startAt.toISOString(), endAt: shift.endAt.toISOString(), reference: shift.id })),
      completedShiftsWithParticipant: params.includeCareHistory
        ? worker.careShifts.filter(
            (shift) =>
              shift.participantId === params.participantId &&
              (COMPLETED_SHIFT_STATUSES as readonly string[]).includes(shift.status),
          ).length
        : null,
    };
  });
}
