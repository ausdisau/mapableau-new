/**
 * NDIS data for transport, for participants and providers.
 *
 * Everything here comes from sources MapAble already loads or is allowed to
 * reach, and every value says where it came from:
 * - Transport price limits: the NDIS support catalogue MapAble has imported
 *   (support category 02, registration group 0108).
 * - Transport providers near a destination: the NDIA Provider Finder list
 *   (registration group "Assistance with travel/transport arrangements").
 * - A participant's transport budget: the NDIA, through the NDIS evidence
 *   SDK. MapAble has no approved NDIA API access (ADR-002), so this stays
 *   unknown and says why. Nothing here decides funding or eligibility.
 */
import { stripAbn } from "@/lib/ndis/abn-utils";
import {
  createNdisEvidenceSdk,
  NDIS_SOURCES,
  type CategoryBudget,
  type NdisEvidence,
} from "@/lib/ndis/sdk";
import { prisma } from "@/lib/prisma";

import { boundingBox, distanceMetres, isValidPoint } from "./geo";
import type { AvailabilityFact, GeoPoint } from "./types";
import { unknownFact, withFreshness } from "./types";

/** Provider Finder index for "Assistance with travel/transport arrangements". */
export const TRANSPORT_REG_GROUP_INDEX = 4;
export const TRANSPORT_REGISTRATION_GROUP = "0108";
export const TRANSPORT_SUPPORT_CATEGORY = "02";
export const PROVIDER_SEARCH_RADIUS_M = 15_000;
const PROVIDER_READ_BOUND = 5_000;
export const COMMISSION_REGISTER_URL =
  NDIS_SOURCES.commission_register.officialUrl;

const PRICING_MAX_AGE_MS =
  NDIS_SOURCES.pricing_schedule.maxAgeDays * 86_400_000;
const PROVIDER_FINDER_MAX_AGE_MS = 30 * 86_400_000;

export type TransportPriceLimit = {
  code: string;
  name: string;
  unit: string | null;
  priceLimitCents: number;
  effectiveFrom: string | null;
};

export type NearbyProviders = {
  total: number;
  /** True when more outlets matched than were read, so the total is a minimum. */
  totalIsMinimum: boolean;
  providers: NearbyTransportProvider[];
  sourceDate: string | null;
};

export type NearbyTransportProvider = {
  id: string;
  name: string;
  suburbOrAddress: string | null;
  distanceMetres: number;
  phone: string | null;
  website: string | null;
};

function isTransportItem(item: {
  code: string;
  registrationGroup: string | null;
  categoryLabel: string | null;
}) {
  return (
    item.code.startsWith(`${TRANSPORT_SUPPORT_CATEGORY}_`) ||
    item.registrationGroup?.replace(/^0*/, "") ===
      TRANSPORT_REGISTRATION_GROUP.replace(/^0*/, "") ||
    /transport/i.test(item.categoryLabel ?? "")
  );
}

/** Current transport price limits from the imported catalogue. */
export async function loadTransportPriceLimits(
  now: Date = new Date(),
): Promise<AvailabilityFact<TransportPriceLimit[]>> {
  const items = await prisma.ndisSupportItem.findMany({
    where: {
      active: true,
      OR: [
        { code: { startsWith: `${TRANSPORT_SUPPORT_CATEGORY}_` } },
        { registrationGroup: { in: [TRANSPORT_REGISTRATION_GROUP, "108"] } },
        { categoryLabel: { contains: "transport", mode: "insensitive" } },
      ],
    },
    take: 40,
    orderBy: { code: "asc" },
    select: {
      code: true,
      name: true,
      unitType: true,
      registrationGroup: true,
      categoryLabel: true,
      priceCapCents: true,
      effectiveFrom: true,
      cataloguePrices: {
        where: {
          effectiveFrom: { lte: now },
          OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
          version: { appliedAt: { not: null } },
        },
        orderBy: { effectiveFrom: "desc" },
        take: 1,
        select: {
          priceCapCents: true,
          unitType: true,
          effectiveFrom: true,
          version: { select: { appliedAt: true } },
        },
      },
    },
  });

  // The oldest catalogue behind any shown price decides freshness: one fresh
  // row must not make an old one look current.
  let oldestAppliedAt: Date | null = null;
  const limits: TransportPriceLimit[] = [];
  for (const item of items.filter(isTransportItem)) {
    const price = item.cataloguePrices[0];
    if (price) {
      const appliedAt = price.version.appliedAt;
      if (appliedAt && (!oldestAppliedAt || appliedAt < oldestAppliedAt))
        oldestAppliedAt = appliedAt;
      limits.push({
        code: item.code,
        name: item.name,
        unit: price.unitType || item.unitType,
        priceLimitCents: price.priceCapCents,
        effectiveFrom: price.effectiveFrom.toISOString(),
      });
    }
  }

  if (limits.length === 0) {
    return unknownFact(
      "ndis_pricing_schedule",
      "No applied NDIS catalogue on MapAble has transport price limits yet. Check the NDIS Pricing Arrangements.",
    );
  }
  return withFreshness(
    {
      source: "ndis_pricing_schedule",
      value: limits,
      state: "confirmed",
      observedAt: oldestAppliedAt?.toISOString() ?? null,
      note: "From the NDIS support catalogue MapAble imported. National price limits; remote areas differ.",
    },
    PRICING_MAX_AGE_MS,
    now,
    "The catalogue was imported more than 30 days ago; check for a newer one.",
  );
}

/** NDIS Provider Finder outlets listing travel/transport, near a point. */
export async function findNearbyTransportProviders(
  centre: GeoPoint,
  now: Date = new Date(),
  limit = 5,
): Promise<AvailabilityFact<NearbyProviders>> {
  if (!isValidPoint(centre)) {
    return unknownFact(
      "ndis_provider_finder",
      "MapAble doesn't know where this place is, so it can't look for providers near it.",
    );
  }
  const box = boundingBox(centre, PROVIDER_SEARCH_RADIUS_M);
  const rows = await prisma.providerOutletRegistry.findMany({
    where: {
      active: true,
      regGroup: { has: TRANSPORT_REG_GROUP_INDEX },
      latitude: { gte: box.minLatitude, lte: box.maxLatitude },
      longitude: { gte: box.minLongitude, lte: box.maxLongitude },
    },
    // The box is a pre-filter; distance is checked below. Read enough that the
    // nearest outlets can't be cut off, and say so if the bound is reached.
    take: PROVIDER_READ_BOUND,
    select: {
      id: true,
      name: true,
      outletName: true,
      address: true,
      latitude: true,
      longitude: true,
      phone: true,
      website: true,
      sourceDate: true,
      importedAt: true,
    },
  });

  const within = rows
    .map((row) => ({
      row,
      distance: distanceMetres(centre, {
        latitude: row.latitude ?? NaN,
        longitude: row.longitude ?? NaN,
      }),
    }))
    .filter(
      ({ distance }) =>
        Number.isFinite(distance) && distance <= PROVIDER_SEARCH_RADIUS_M,
    )
    .sort((a, b) => a.distance - b.distance);

  const newestImport = rows.reduce<Date | null>(
    (latest, row) =>
      !latest || row.importedAt > latest ? row.importedAt : latest,
    null,
  );
  if (rows.length === 0 || !newestImport) {
    return unknownFact(
      "ndis_provider_finder",
      "No NDIS Provider Finder outlets for travel and transport are loaded near here.",
    );
  }
  return withFreshness(
    {
      source: "ndis_provider_finder",
      value: {
        total: within.length,
        totalIsMinimum: rows.length >= PROVIDER_READ_BOUND,
        sourceDate: rows[0]?.sourceDate ?? null,
        providers: within.slice(0, limit).map(({ row, distance }) => ({
          id: row.id,
          name:
            row.outletName && row.outletName !== row.name
              ? `${row.name} (${row.outletName})`
              : row.name,
          suburbOrAddress: row.address,
          distanceMetres: distance,
          phone: row.phone,
          website: row.website,
        })),
      },
      state: "confirmed",
      observedAt: newestImport.toISOString(),
      note: "Listed in the NDIA Provider Finder for travel and transport. A listing is not a check of quality or availability.",
    },
    PROVIDER_FINDER_MAX_AGE_MS,
    now,
    "The Provider Finder list was loaded more than 30 days ago.",
  );
}

/**
 * The participant's NDIS transport budget, through the evidence SDK.
 * With no approved NDIA access and no stored consent this is unknown, and
 * the SDK's note says which of those is missing.
 */
export async function readTransportBudget(
  participantId: string,
): Promise<NdisEvidence<CategoryBudget>> {
  const sdk = createNdisEvidenceSdk();
  return sdk.ndia.getCategoryBudget({
    participantId,
    consent: null,
    supportCategoryCode: TRANSPORT_SUPPORT_CATEGORY,
  });
}

export type ProviderNdisStanding = {
  organisationName: string;
  abnOnFile: boolean;
  registrationClaimed: AvailabilityFact<string | null>;
  providerFinderTransport: AvailabilityFact<{
    outlets: number;
    sourceDate: string | null;
  }>;
  commissionRegisterUrl: string;
};

/** What MapAble can say about a provider's NDIS standing for transport. */
export async function loadProviderNdisStanding(
  organisationId: string,
  now: Date = new Date(),
): Promise<ProviderNdisStanding | null> {
  const organisation = await prisma.organisation.findUnique({
    where: { id: organisationId },
    select: {
      name: true,
      abn: true,
      ndisRegistrationClaimed: true,
      ndisRegistrationNumber: true,
    },
  });
  if (!organisation) return null;

  const abn = organisation.abn ? stripAbn(organisation.abn) : null;
  const outlets = abn
    ? await prisma.providerOutletRegistry.findMany({
        where: { abn, active: true },
        select: { regGroup: true, sourceDate: true, importedAt: true },
        take: 200,
      })
    : [];
  const transportOutlets = outlets.filter((outlet) =>
    outlet.regGroup.includes(TRANSPORT_REG_GROUP_INDEX),
  );
  const newestImport = outlets.reduce<Date | null>(
    (latest, row) =>
      !latest || row.importedAt > latest ? row.importedAt : latest,
    null,
  );

  const providerFinderTransport: AvailabilityFact<{
    outlets: number;
    sourceDate: string | null;
  }> = !abn
    ? unknownFact(
        "ndis_provider_finder",
        "Add your ABN to your organisation so MapAble can match the Provider Finder list.",
      )
    : outlets.length === 0
      ? unknownFact(
          "ndis_provider_finder",
          "Your ABN isn't in the Provider Finder list MapAble has loaded.",
        )
      : withFreshness(
          {
            source: "ndis_provider_finder",
            value: {
              outlets: transportOutlets.length,
              sourceDate: outlets[0]?.sourceDate ?? null,
            },
            state: "confirmed",
            observedAt: newestImport?.toISOString() ?? null,
            note:
              transportOutlets.length > 0
                ? "Provider Finder lists your ABN for travel and transport."
                : "Provider Finder lists your ABN, but not for travel and transport.",
          },
          PROVIDER_FINDER_MAX_AGE_MS,
          now,
          "The Provider Finder list was loaded more than 30 days ago.",
        );

  return {
    organisationName: organisation.name,
    abnOnFile: Boolean(abn),
    registrationClaimed: organisation.ndisRegistrationClaimed
      ? {
          source: "provider_declared",
          value: organisation.ndisRegistrationNumber,
          state: "declared",
          observedAt: null,
          note: "Your organisation says it is NDIS registered. MapAble has not checked the Commission register.",
        }
      : unknownFact(
          "provider_declared",
          "Your organisation hasn't said it is NDIS registered.",
        ),
    providerFinderTransport,
    commissionRegisterUrl: COMMISSION_REGISTER_URL,
  };
}
