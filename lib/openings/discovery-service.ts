import { assertServiceOpeningsEnabled } from "@/lib/config/service-openings";
import {
  normaliseSuburbSlug,
  openingServesSuburb,
} from "@/lib/openings/geo/western-sydney";
import { toOpeningDto } from "@/lib/openings/openings-service";
import type { PlaceType } from "@/lib/openings/types";
import { prisma } from "@/lib/prisma";

export type DiscoverOpeningsInput = {
  participantId: string;
  serviceType: string;
  placeType: PlaceType;
  suburb: string;
  crossDistrict?: boolean;
  windowStart?: Date;
  windowEnd?: Date;
  /** Extra travel buffer the participant needs beyond the opening's own buffers. */
  travelBufferMinutes?: number;
};

/**
 * Discover openings matched to place + suburb, with strict serviceType isolation
 * so a transport vacancy cannot surface as community support.
 */
export async function discoverOpenings(input: DiscoverOpeningsInput) {
  assertServiceOpeningsEnabled();
  const now = new Date();
  const suburb = normaliseSuburbSlug(input.suburb);
  const crossDistrict = input.crossDistrict ?? true;
  const extraBuffer = input.travelBufferMinutes ?? 0;

  const hidden = await prisma.participantHiddenProvider.findMany({
    where: { participantId: input.participantId },
    select: { providerOrgId: true },
  });
  const hiddenIds = new Set(hidden.map((h) => h.providerOrgId));

  const openings = await prisma.serviceOpening.findMany({
    where: {
      status: "published",
      serviceType: input.serviceType,
      expiresAt: { gt: now },
      remainingCapacity: { gt: 0 },
      placeTypes: { has: input.placeType },
      ...(input.windowStart || input.windowEnd
        ? {
            AND: [
              ...(input.windowEnd
                ? [{ windowStart: { lte: input.windowEnd } }]
                : []),
              ...(input.windowStart
                ? [{ windowEnd: { gte: input.windowStart } }]
                : []),
            ],
          }
        : {}),
    },
    include: {
      organisation: {
        select: {
          id: true,
          name: true,
          status: true,
          serviceOfferings: {
            where: {
              deletedAt: null,
              status: "active",
              serviceType: input.serviceType,
            },
            take: 5,
          },
          providerCapabilityEvidence: {
            where: { revokedAt: null },
            orderBy: { updatedAt: "desc" },
            take: 10,
          },
        },
      },
    },
    orderBy: [{ windowStart: "asc" }, { remainingCapacity: "desc" }],
    take: 100,
  });

  const matched = openings.filter((opening) => {
    if (hiddenIds.has(opening.organisationId)) return false;
    if (opening.organisation.status !== "active") return false;
    // Strict service-type isolation: organisation must also offer this type
    // OR the opening itself is the source of truth for partner-published capacity.
    // Still reject if opening.serviceType already filtered — double-check equality.
    if (opening.serviceType !== input.serviceType) return false;

    if (
      !openingServesSuburb(
        opening.servesAreas,
        opening.serviceAreaCode,
        suburb,
        { crossDistrict },
      )
    ) {
      return false;
    }

    // Travel buffer: participant needs room around the window edges.
    if (extraBuffer > 0) {
      const requiredBefore = opening.travelBufferBeforeMinutes + extraBuffer;
      const requiredAfter = opening.travelBufferAfterMinutes + extraBuffer;
      const spanMs =
        opening.windowEnd.getTime() - opening.windowStart.getTime();
      const bufferMs = (requiredBefore + requiredAfter) * 60_000;
      if (spanMs < bufferMs) return false;
    }

    return true;
  });

  return matched.map((opening) => {
    const dto = toOpeningDto(opening);
    return {
      ...dto,
      organisationName: opening.organisation.name,
      evidence: opening.organisation.providerCapabilityEvidence.map((e) => ({
        capability: e.capability,
        source: e.source,
        verificationStatus: e.verificationStatus,
        observedAt: e.updatedAt.toISOString(),
      })),
      mapPoint: {
        // Approximate demo coordinates for list/map parity (not live GPS).
        suburb: opening.serviceAreaCode,
        label: opening.organisation.name,
      },
      listSummary: [
        opening.organisation.name,
        opening.serviceType.replace(/_/g, " "),
        `Serves ${opening.servesAreas.join(", ") || opening.serviceAreaCode}`,
        dto.availabilityLabel === "requires_confirmation"
          ? "Requires provider confirmation"
          : `${opening.remainingCapacity} place(s)`,
        opening.priceCents != null
          ? `$${(opening.priceCents / 100).toFixed(2)} ${opening.currency}`
          : "Price not stated",
      ].join(" · "),
    };
  });
}

export function compareOpenings(
  openings: Awaited<ReturnType<typeof discoverOpenings>>,
) {
  return openings.map((opening) => ({
    openingId: opening.id,
    organisationId: opening.organisationId,
    organisationName: opening.organisationName,
    serviceType: opening.serviceType,
    availabilityLabel: opening.availabilityLabel,
    remainingCapacity: opening.remainingCapacity,
    priceCents: opening.priceCents,
    accessCapabilities: opening.accessCapabilities,
    travelBuffers: {
      beforeMinutes: opening.travelBufferBeforeMinutes,
      afterMinutes: opening.travelBufferAfterMinutes,
      terms: opening.travelTerms,
    },
    windowStart: opening.windowStart,
    windowEnd: opening.windowEnd,
    servesAreas: opening.servesAreas,
    placeTypes: opening.placeTypes,
    verifiedEvidence: opening.evidence.filter(
      (e) => e.verificationStatus === "verified",
    ),
    limitations: [
      ...(opening.availabilityLabel === "requires_confirmation"
        ? ["Availability requires provider confirmation"]
        : []),
      ...(opening.evidence.length === 0
        ? ["Accessibility evidence is missing"]
        : []),
      ...(opening.priceCents == null ? ["Price is not stated"] : []),
    ],
  }));
}
