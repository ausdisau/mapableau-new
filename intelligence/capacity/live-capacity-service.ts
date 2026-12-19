import { prisma } from "@/lib/prisma";

function remainingCapacity(total: number, booked: number) {
  return Math.max(0, total - booked);
}

/** Largest page a single capacity query returns. */
export const PAGE_SIZE = 50;
/** Most records one request will check before saying the search was incomplete. */
export const MAX_RECORDS_CHECKED = 500;

export type SearchCoverage = {
  /** Records read and checked. */
  checked: number;
  /** False when more records matched than the request was allowed to check. */
  complete: boolean;
};

/**
 * Reads every page by id so no record is dropped by query order, up to a cap.
 * When the cap is reached, a one-row probe says whether anything was left unchecked.
 */
export async function readAllPages<T>(
  readPage: (afterId: string | undefined, limit: number) => Promise<T[]>,
  idOf: (item: T) => string,
  cap: number = MAX_RECORDS_CHECKED,
): Promise<{ items: T[]; coverage: SearchCoverage }> {
  const items: T[] = [];
  let afterId: string | undefined;
  for (;;) {
    const page = await readPage(afterId, PAGE_SIZE);
    items.push(...page);
    const last = page.at(-1);
    if (page.length < PAGE_SIZE || !last) {
      return { items, coverage: { checked: items.length, complete: true } };
    }
    afterId = idOf(last);
    if (items.length >= cap) {
      const more = await readPage(afterId, 1);
      return { items, coverage: { checked: items.length, complete: more.length === 0 } };
    }
  }
}

export async function readVerifiedProviderCapacity(params: {
  region?: string;
  serviceType?: string;
  days?: number;
  /** Provider organisations to leave out, e.g. ones the participant has hidden. */
  excludedOrganisationIds?: string[];
  /** "name" keeps the historical A–Z query order; "id" avoids name-based truncation. */
  order?: "name" | "id";
  /** Keyset cursor for paging; forces id order. */
  afterId?: string;
  limit?: number;
}) {
  const now = new Date();
  const to = new Date(now.getTime() + Math.min(Math.max(params.days ?? 14, 1), 90) * 86_400_000);
  const organisations = await prisma.organisation.findMany({
    where: {
      status: "active",
      organisationType: "care_provider",
      ...(params.region ? { serviceRegions: { has: params.region } } : {}),
      ...(params.excludedOrganisationIds?.length || params.afterId
        ? {
            id: {
              ...(params.excludedOrganisationIds?.length
                ? { notIn: params.excludedOrganisationIds }
                : {}),
              ...(params.afterId ? { gt: params.afterId } : {}),
            },
          }
        : {}),
    },
    take: Math.min(Math.max(params.limit ?? 20, 1), PAGE_SIZE),
    orderBy: params.order === "id" || params.afterId ? { id: "asc" } : { name: "asc" },
    select: {
      id: true,
      name: true,
      serviceRegions: true,
      verificationStatus: true,
      ndisRegistrationClaimed: true,
      insuranceStatus: true,
      workerProfiles: {
        where: { active: true },
        select: { id: true, verificationStatus: true },
      },
      capacityBlocks: {
        where: {
          date: { gte: now, lte: to },
          ...(params.serviceType ? { serviceType: params.serviceType } : {}),
        },
        orderBy: { date: "asc" },
        select: {
          id: true,
          date: true,
          serviceType: true,
          totalCapacity: true,
          bookedCapacity: true,
          notes: true,
        },
      },
      availabilityWindows: {
        where: { active: true, effectiveFrom: { lte: to }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: now } }] },
        select: { id: true, dayOfWeek: true, startTime: true, endTime: true, timezone: true },
      },
    },
  });

  return organisations.map((organisation) => ({
    organisationId: organisation.id,
    name: organisation.name,
    serviceRegions: organisation.serviceRegions,
    evidence: {
      organisationVerification: organisation.verificationStatus,
      ndisRegistrationClaim: organisation.ndisRegistrationClaimed,
      insuranceStatus: organisation.insuranceStatus ?? "unknown",
      activeWorkerCount: organisation.workerProfiles.length,
      verifiedWorkerCount: organisation.workerProfiles.filter((worker) => worker.verificationStatus === "verified").length,
      availabilityWindowCount: organisation.availabilityWindows.length,
    },
    capacity: organisation.capacityBlocks.map((block) => ({
      ...block,
      remainingCapacity: remainingCapacity(block.totalCapacity, block.bookedCapacity),
      evidenceSource: "provider_capacity_record",
    })),
    availabilityWindows: organisation.availabilityWindows.map((window) => ({
      ...window,
      evidenceSource: "provider_availability_record",
    })),
    notices: [
      organisation.verificationStatus === "verified"
        ? "MapAble organisation verification is recorded."
        : "The organisation is not recorded as MapAble verified.",
      organisation.ndisRegistrationClaimed
        ? "NDIS registration is provider-claimed and is not treated as independent verification."
        : "No NDIS registration claim is recorded.",
    ],
  }));
}

export async function readVerifiedWorkerCapabilities(params: {
  region?: string;
  serviceType?: string;
  /** Every listed service type must be offered (takes precedence over serviceType). */
  serviceTypesAll?: string[];
  language?: string;
  highIntensityRequired?: boolean;
  /** Provider organisations to leave out, e.g. ones the participant has hidden. */
  excludedOrganisationIds?: string[];
  /** Return availability windows effective at this instant instead of now. */
  availableAt?: Date;
  /** "name" keeps the historical A–Z query order; "id" avoids name-based truncation. */
  order?: "name" | "id";
  /** Keyset cursor for paging; forces id order. */
  afterId?: string;
  limit?: number;
}) {
  const now = new Date();
  const windowAt = params.availableAt ?? now;
  const workers = await prisma.workerProfile.findMany({
    where: {
      active: true,
      ...(params.region ? { serviceRegions: { has: params.region } } : {}),
      ...(params.serviceTypesAll?.length
        ? { serviceTypes: { hasEvery: params.serviceTypesAll } }
        : params.serviceType
          ? { serviceTypes: { has: params.serviceType } }
          : {}),
      ...(params.language ? { languages: { has: params.language } } : {}),
      ...(params.highIntensityRequired ? { highIntensityCompetencyVerified: true } : {}),
      ...(params.excludedOrganisationIds?.length
        ? { organisationId: { notIn: params.excludedOrganisationIds } }
        : {}),
      ...(params.afterId ? { id: { gt: params.afterId } } : {}),
    },
    take: Math.min(Math.max(params.limit ?? 20, 1), PAGE_SIZE),
    orderBy: params.order === "id" || params.afterId ? { id: "asc" } : { displayName: "asc" },
    select: {
      id: true,
      organisationId: true,
      displayName: true,
      profileSummary: true,
      serviceTypes: true,
      serviceRegions: true,
      languages: true,
      communicationCapabilities: true,
      qualificationsSummary: true,
      workerScreeningStatus: true,
      wwccStatus: true,
      firstAidStatus: true,
      insuranceStatus: true,
      verificationStatus: true,
      highIntensityCompetencyVerified: true,
      organisation: { select: { name: true, verificationStatus: true, status: true } },
      trustCredentials: {
        where: { status: "verified", OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
        select: { credentialType: true, issuerDid: true, expiresAt: true, verificationMethod: true },
      },
      availabilityWindows: {
        where: { active: true, effectiveFrom: { lte: windowAt }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: windowAt } }] },
        select: { dayOfWeek: true, startTime: true, endTime: true, timezone: true },
      },
    },
  });

  return workers.map((worker) => ({
    workerProfileId: worker.id,
    organisationId: worker.organisationId,
    organisationName: worker.organisation.name,
    displayName: worker.displayName,
    declaredCapabilities: {
      serviceTypes: worker.serviceTypes,
      serviceRegions: worker.serviceRegions,
      languages: worker.languages,
      communicationCapabilities: worker.communicationCapabilities,
      qualificationsSummary: worker.qualificationsSummary,
    },
    recordedChecks: {
      workerProfileVerification: worker.verificationStatus,
      organisationVerification: worker.organisation.verificationStatus,
      workerScreening: worker.workerScreeningStatus,
      workingWithChildren: worker.wwccStatus,
      firstAid: worker.firstAidStatus,
      insurance: worker.insuranceStatus,
      highIntensityCompetencyVerified: worker.highIntensityCompetencyVerified,
    },
    verifiedTrustCredentials: worker.trustCredentials.map((credential) => ({
      ...credential,
      evidenceSource: "verified_trust_credential",
    })),
    availabilityWindows: worker.availabilityWindows.map((window) => ({
      ...window,
      evidenceSource: "worker_availability_record",
    })),
    notices: [
      "Capabilities and preferences are reported separately from verification evidence.",
      "This record is not a recommendation, assignment or guarantee of availability.",
    ],
  }));
}

type ProviderQuery = Omit<Parameters<typeof readVerifiedProviderCapacity>[0], "afterId" | "limit" | "order">;
type WorkerQuery = Omit<Parameters<typeof readVerifiedWorkerCapabilities>[0], "afterId" | "limit" | "order">;

/** Every matching provider, paged by id, so none is left out by query order. */
export function readAllVerifiedProviderCapacity(params: ProviderQuery, cap?: number) {
  return readAllPages(
    (afterId, limit) => readVerifiedProviderCapacity({ ...params, order: "id", afterId, limit }),
    (provider) => provider.organisationId,
    cap,
  );
}

/** Every matching worker, paged by id, so none is left out by query order. */
export function readAllVerifiedWorkerCapabilities(params: WorkerQuery, cap?: number) {
  return readAllPages(
    (afterId, limit) => readVerifiedWorkerCapabilities({ ...params, order: "id", afterId, limit }),
    (worker) => worker.workerProfileId,
    cap,
  );
}
