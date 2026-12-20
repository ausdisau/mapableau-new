/**
 * Venue-published accessible parking.
 *
 * No new tables: a venue's owner publishes through the existing Access Graph
 * observation service (`AccessObservationRecord`, source "venue", status
 * "venue_reported"), so the provenance, audit event and freshness review
 * fields already in the access domain apply. MapAble shows what the venue
 * said as "said, not checked" and never upgrades it to confirmed.
 */
import {
  AccessGraphError,
  createAccessObservation,
} from "@/lib/access/infrastructure/observation-service";
import { prisma } from "@/lib/prisma";

import type { AvailabilityFact } from "./types";
import { unknownFact, withFreshness } from "./types";

export const VENUE_PARKING_FEATURES = {
  baysTotal: {
    featureKey: "accessible_parking.bays_total",
    ontologyConceptId: "transport.accessible_parking",
  },
  baysFreeNow: {
    featureKey: "accessible_parking.bays_free_now",
    ontologyConceptId: "transport.accessible_parking",
  },
  dropOff: {
    featureKey: "accessible_dropoff.available",
    ontologyConceptId: "transport.accessible_dropoff",
  },
} as const;

/** A count of bays changes rarely; a "free now" count is only good for a short while. */
export const BAYS_TOTAL_MAX_AGE_MS = 180 * 86_400_000;
export const BAYS_FREE_NOW_MAX_AGE_MS = 2 * 3_600_000;
export const DROP_OFF_MAX_AGE_MS = 180 * 86_400_000;

export type VenueParkingFacts = {
  baysTotal: AvailabilityFact<number>;
  baysFreeNow: AvailabilityFact<number>;
  dropOff: AvailabilityFact<boolean>;
  note: string | null;
};

export type VenueParkingInput = {
  placeId: string;
  baysTotal: number;
  baysFreeNow?: number | null;
  dropOffAvailable?: boolean | null;
};

type ObservationRow = {
  featureKey: string;
  valueJson: unknown;
  observedAt: Date;
  disputed: boolean;
};

/** Pure: folds the newest observation per feature into facts. */
export function foldVenueParking(
  rows: ObservationRow[],
  now: Date,
): VenueParkingFacts {
  const newest = new Map<string, ObservationRow>();
  for (const row of rows) {
    const current = newest.get(row.featureKey);
    if (!current || row.observedAt > current.observedAt)
      newest.set(row.featureKey, row);
  }

  function numberFact(
    featureKey: string,
    maxAgeMs: number,
    staleNote: string,
  ): AvailabilityFact<number> {
    const row = newest.get(featureKey);
    if (
      !row ||
      typeof row.valueJson !== "number" ||
      !Number.isInteger(row.valueJson) ||
      row.valueJson < 0
    ) {
      return unknownFact("venue_declared", "The venue has not published this.");
    }
    if (row.disputed) {
      return {
        source: "venue_declared",
        value: row.valueJson,
        state: "conflict",
        observedAt: row.observedAt.toISOString(),
        note: "Someone has disputed what the venue published. A person needs to look.",
      };
    }
    return withFreshness(
      {
        source: "venue_declared",
        value: row.valueJson,
        state: "declared",
        observedAt: row.observedAt.toISOString(),
        note: "Published by the venue. MapAble has not checked it.",
      },
      maxAgeMs,
      now,
      staleNote,
    );
  }

  const dropOffRow = newest.get(VENUE_PARKING_FEATURES.dropOff.featureKey);
  const dropOff: AvailabilityFact<boolean> =
    dropOffRow && typeof dropOffRow.valueJson === "boolean"
      ? withFreshness(
          {
            source: "venue_declared",
            value: dropOffRow.valueJson,
            state: dropOffRow.disputed ? "conflict" : "declared",
            observedAt: dropOffRow.observedAt.toISOString(),
            note: dropOffRow.disputed
              ? "Someone has disputed this. A person needs to look."
              : "Published by the venue. MapAble has not checked it.",
          },
          DROP_OFF_MAX_AGE_MS,
          now,
          "Published more than six months ago; ask the venue.",
        )
      : unknownFact(
          "venue_declared",
          "The venue has not said whether there is an accessible drop-off point.",
        );

  return {
    baysTotal: numberFact(
      VENUE_PARKING_FEATURES.baysTotal.featureKey,
      BAYS_TOTAL_MAX_AGE_MS,
      "Published more than six months ago; ask the venue.",
    ),
    baysFreeNow: numberFact(
      VENUE_PARKING_FEATURES.baysFreeNow.featureKey,
      BAYS_FREE_NOW_MAX_AGE_MS,
      "Published more than two hours ago; bays may have filled.",
    ),
    dropOff,
    note: null,
  };
}

export async function readVenueParking(
  placeId: string,
  now: Date = new Date(),
): Promise<VenueParkingFacts> {
  const rows = await prisma.accessObservationRecord.findMany({
    where: {
      placeId,
      sourceType: "venue",
      featureKey: {
        in: Object.values(VENUE_PARKING_FEATURES).map(
          (feature) => feature.featureKey,
        ),
      },
    },
    select: {
      featureKey: true,
      valueJson: true,
      observedAt: true,
      disputed: true,
    },
    orderBy: { observedAt: "desc" },
    take: 30,
  });
  return foldVenueParking(rows, now);
}

/** Places whose venue profile this user owns, or whose venue claim was approved. */
export async function listPublishableVenues(userId: string) {
  const [profiles, claims] = await Promise.all([
    prisma.accessVenueProfile.findMany({
      where: { ownerUserId: userId },
      select: { place: { select: { id: true, name: true, suburb: true } } },
      take: 50,
    }),
    prisma.accessVenueClaim.findMany({
      where: { userId, status: "approved" },
      select: { place: { select: { id: true, name: true, suburb: true } } },
      take: 50,
    }),
  ]);
  const venues = new Map<
    string,
    { id: string; name: string; suburb: string | null }
  >();
  for (const { place } of [...profiles, ...claims]) venues.set(place.id, place);
  return [...venues.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export async function canPublishVenueParking(
  userId: string,
  placeId: string,
): Promise<boolean> {
  const [profile, claim] = await Promise.all([
    prisma.accessVenueProfile.findFirst({
      where: { placeId, ownerUserId: userId },
      select: { id: true },
    }),
    prisma.accessVenueClaim.findFirst({
      where: { placeId, userId, status: "approved" },
      select: { id: true },
    }),
  ]);
  return Boolean(profile || claim);
}

export class VenueParkingError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "VenueParkingError";
  }
}

const MAX_BAYS = 500;

export function validateVenueParkingInput(
  input: VenueParkingInput,
): string | null {
  if (!input.placeId?.trim()) return "Choose a venue.";
  if (
    !Number.isInteger(input.baysTotal) ||
    input.baysTotal < 0 ||
    input.baysTotal > MAX_BAYS
  ) {
    return "Accessible bays must be a whole number from 0 to 500.";
  }
  if (input.baysFreeNow !== null && input.baysFreeNow !== undefined) {
    if (!Number.isInteger(input.baysFreeNow) || input.baysFreeNow < 0) {
      return "Bays free now must be a whole number, 0 or more.";
    }
    if (input.baysFreeNow > input.baysTotal)
      return "Bays free now can't be more than the bays you have.";
  }
  return null;
}

/**
 * Publishes a venue's accessible parking as venue-reported observations.
 * Only the venue's owner (profile owner or approved claimant) may publish.
 */
export async function publishVenueParking(
  userId: string,
  input: VenueParkingInput,
  now: Date = new Date(),
) {
  const invalid = validateVenueParkingInput(input);
  if (invalid) throw new VenueParkingError(invalid, 400);
  if (!(await canPublishVenueParking(userId, input.placeId))) {
    throw new VenueParkingError(
      "Only the venue's owner can publish its parking.",
      403,
    );
  }

  const observedAt = now.toISOString();
  const base = {
    sourceType: "venue" as const,
    verificationStatus: "venue_reported" as const,
    evidenceKinds: ["venue_declaration"],
    placeId: input.placeId,
    observerUserId: userId,
    observedAt,
  };
  const writes: Array<Parameters<typeof createAccessObservation>[0]> = [
    {
      ...base,
      ...VENUE_PARKING_FEATURES.baysTotal,
      value: input.baysTotal,
      unit: "bays",
    },
  ];
  if (input.baysFreeNow !== null && input.baysFreeNow !== undefined) {
    writes.push({
      ...base,
      ...VENUE_PARKING_FEATURES.baysFreeNow,
      value: input.baysFreeNow,
      unit: "bays",
    });
  }
  if (input.dropOffAvailable !== null && input.dropOffAvailable !== undefined) {
    writes.push({
      ...base,
      ...VENUE_PARKING_FEATURES.dropOff,
      value: input.dropOffAvailable,
    });
  }

  try {
    for (const write of writes) await createAccessObservation(write);
  } catch (error) {
    if (error instanceof AccessGraphError)
      throw new VenueParkingError(error.message, error.status);
    throw error;
  }
  return readVenueParking(input.placeId, now);
}
