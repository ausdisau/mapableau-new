/**
 * The participant's availability snapshot: one destination, one time.
 *
 * Reads only. Each source fails on its own: if TfNSW is down, the venue,
 * vehicle and NDIS rows still come back, and the car park row says why it
 * is unknown. Nothing here books, holds or assigns anything.
 */
import {
  isTfnswCarParkAvailable,
  isTransportAvailabilityEnabled,
} from "@/lib/config/transport-availability";
import type { CategoryBudget } from "@/lib/ndis/sdk";
import { prisma } from "@/lib/prisma";
import {
  listTfnswCarParks,
  type TfnswCarPark,
} from "@/lib/tfnsw/carpark-service";
import type { MobilityRequirements } from "@/lib/transport/mobility-schema";

import { nearestCarParks, type CarParkReading } from "./carparks";
import { isValidPoint } from "./geo";
import {
  buildParticipantLedger,
  summariseLedger,
  type AvailabilityLedgerRow,
  type LedgerSummary,
} from "./ledger";
import { buildTransportMap, type TransportMapModel } from "./map-model";
import {
  findNearbyTransportProviders,
  loadTransportPriceLimits,
  readTransportBudget,
  type NearbyProviders,
  type TransportPriceLimit,
} from "./ndis";
import {
  findNearbyAccessPlaces,
  type NearbyAccessResult,
} from "./nearby-access";
import { unknownFact, type AvailabilityFailure, type GeoPoint } from "./types";
import { findDeclaredVehicles, type DeclaredVehicleOffer } from "./vehicles";
import {
  foldVenueParking,
  readVenueParking,
  type VenueParkingFacts,
} from "./venue-parking";

const UNAVAILABLE_NOTE = "MapAble couldn't read this just now. Try again.";

export type Destination =
  | { kind: "place"; placeId: string }
  | { kind: "car_park"; facilityId: string };

export type ResolvedDestination = {
  kind: Destination["kind"];
  id: string;
  name: string;
  suburb: string | null;
  point: GeoPoint;
};

export type DestinationOption = {
  kind: Destination["kind"];
  id: string;
  name: string;
  detail: string | null;
};

export type ParticipantSnapshot = {
  ok: true;
  destination: Omit<ResolvedDestination, "point">;
  arriveAt: string;
  generatedAt: string;
  summary: LedgerSummary;
  rows: AvailabilityLedgerRow[];
  carParks: {
    enabled: boolean;
    failed: boolean;
    /** Some TfNSW facilities couldn't be read, so "none nearby" can't be said. */
    incomplete: boolean;
    readings: CarParkReading[];
  };
  venue: VenueParkingFacts | null;
  vehicleOffers: Array<{ organisationName: string; vehicleCount: number }>;
  priceLimits: Array<{
    code: string;
    name: string;
    unit: string | null;
    priceLimitCents: number;
  }>;
  providers: Array<{
    id: string;
    name: string;
    suburbOrAddress: string | null;
    distanceMetres: number;
    phone: string | null;
    website: string | null;
  }>;
  /** What is around the destination, for the map and its list. */
  map: TransportMapModel;
};

/** The map shows more car parks than the ledger summarises. */
const MAP_CARPARK_LIMIT = 8;

const MAX_HOURS_BACK = 1;
const MAX_DAYS_AHEAD = 60;

/** A slow TfNSW must not hold up the rest of the snapshot. */
export const CARPARK_DEADLINE_MS = 8_000;

type CarParkLoad = {
  parks: TfnswCarPark[];
  failed: boolean;
  incomplete: boolean;
};

async function safeCarParks(): Promise<CarParkLoad> {
  if (!isTfnswCarParkAvailable())
    return { parks: [], failed: false, incomplete: false };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const feed = await Promise.race([
      listTfnswCarParks(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("TfNSW car park deadline")),
          CARPARK_DEADLINE_MS,
        );
      }),
    ]);
    return {
      parks: feed.parks,
      failed: false,
      incomplete: feed.missingFacilities > 0,
    };
  } catch {
    return { parks: [], failed: true, incomplete: false };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Each source fails on its own: an error becomes that row's "unknown". */
async function orFallback<T>(work: Promise<T>, fallback: T): Promise<T> {
  try {
    return await work;
  } catch (error) {
    console.error(
      "transport availability source failed",
      error instanceof Error ? error.message : error,
    );
    return fallback;
  }
}

export async function resolveDestination(
  destination: Destination,
): Promise<ResolvedDestination | null> {
  if (destination.kind === "place") {
    const place = await prisma.accessPlace.findFirst({
      where: { id: destination.placeId, status: "published" },
      select: {
        id: true,
        name: true,
        suburb: true,
        location: { select: { latitude: true, longitude: true } },
      },
    });
    if (!place?.location) return null;
    const point = {
      latitude: place.location.latitude,
      longitude: place.location.longitude,
    };
    return isValidPoint(point)
      ? {
          kind: "place",
          id: place.id,
          name: place.name,
          suburb: place.suburb,
          point,
        }
      : null;
  }
  const { parks } = await safeCarParks();
  const park = parks.find(
    (candidate) => candidate.facilityId === destination.facilityId,
  );
  if (!park || park.latitude === null || park.longitude === null) return null;
  return {
    kind: "car_park",
    id: park.facilityId,
    name: park.facilityName,
    suburb: park.suburb,
    point: { latitude: park.latitude, longitude: park.longitude },
  };
}

/** Published MapAble places with a location, plus TfNSW car parks when live data is on. */
export async function searchDestinations(
  query: string,
): Promise<DestinationOption[]> {
  const q = query.trim().slice(0, 80);
  if (q.length < 2) return [];
  const [places, { parks }] = await Promise.all([
    prisma.accessPlace.findMany({
      where: {
        status: "published",
        location: { isNot: null },
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { suburb: { contains: q, mode: "insensitive" } },
        ],
      },
      orderBy: { name: "asc" },
      take: 8,
      select: { id: true, name: true, suburb: true, addressText: true },
    }),
    safeCarParks(),
  ]);
  const needle = q.toLowerCase();
  const carParks = parks
    .filter(
      (park) =>
        park.latitude !== null &&
        (park.facilityName.toLowerCase().includes(needle) ||
          park.suburb?.toLowerCase().includes(needle)),
    )
    .slice(0, 4);
  return [
    ...places.map((place) => ({
      kind: "place" as const,
      id: place.id,
      name: place.name,
      detail: place.suburb ?? place.addressText,
    })),
    ...carParks.map((park) => ({
      kind: "car_park" as const,
      id: park.facilityId,
      name: park.facilityName,
      detail: park.suburb ? `TfNSW car park, ${park.suburb}` : "TfNSW car park",
    })),
  ];
}

export function validateArrival(arriveAt: Date, now: Date): string | null {
  if (!Number.isFinite(arriveAt.getTime()))
    return "Choose when you want to arrive.";
  if (arriveAt.getTime() < now.getTime() - MAX_HOURS_BACK * 3_600_000)
    return "That time has passed. Choose a time from now on.";
  if (arriveAt.getTime() > now.getTime() + MAX_DAYS_AHEAD * 86_400_000)
    return "Choose a time within the next 60 days.";
  return null;
}

export async function buildParticipantSnapshot(input: {
  participantId: string;
  destination: Destination;
  arriveAt: Date;
  needs: MobilityRequirements;
  now?: Date;
}): Promise<ParticipantSnapshot | AvailabilityFailure> {
  if (!isTransportAvailabilityEnabled()) {
    return {
      ok: false,
      reason: "disabled",
      message: "Parking and transport availability is switched off.",
    };
  }
  const now = input.now ?? new Date();
  const invalid = validateArrival(input.arriveAt, now);
  if (invalid) return { ok: false, reason: "invalid", message: invalid };

  const destination = await resolveDestination(input.destination);
  if (!destination) {
    return {
      ok: false,
      reason: "not_found",
      message: "MapAble can't find that place, or doesn't know where it is.",
    };
  }

  const carParksEnabled = isTfnswCarParkAvailable();
  const [carParkFeed, venue, vehicles, priceLimits, providers, budget, access] =
    await Promise.all([
      safeCarParks(),
      destination.kind === "place"
        ? orFallback(
            readVenueParking(destination.id, now),
            foldVenueParking([], now),
          )
        : Promise.resolve(null),
      orFallback(
        findDeclaredVehicles(input.arriveAt, input.needs),
        unknownFact<DeclaredVehicleOffer[]>(
          "provider_declared",
          UNAVAILABLE_NOTE,
        ),
      ),
      orFallback(
        loadTransportPriceLimits(now),
        unknownFact<TransportPriceLimit[]>(
          "ndis_pricing_schedule",
          UNAVAILABLE_NOTE,
        ),
      ),
      orFallback(
        findNearbyTransportProviders(destination.point, now),
        unknownFact<NearbyProviders>("ndis_provider_finder", UNAVAILABLE_NOTE),
      ),
      orFallback(readTransportBudget(input.participantId), {
        ...unknownFact<CategoryBudget>("ndia_budget", UNAVAILABLE_NOTE),
        source: "ndia_budget" as const,
        consentId: null,
        synthetic: false,
      }),
      orFallback<NearbyAccessResult | null>(
        findNearbyAccessPlaces(destination.point, {
          excludePlaceId: destination.kind === "place" ? destination.id : null,
        }),
        null,
      ),
    ]);
  // Readings are taken "now": a live count says nothing about tomorrow.
  const readings = nearestCarParks(carParkFeed.parks, destination.point, now);

  const rows = buildParticipantLedger({
    arriveAt: input.arriveAt,
    destinationKind: destination.kind,
    venue,
    carParks: {
      enabled: carParksEnabled,
      failed: carParkFeed.failed,
      incomplete: carParkFeed.incomplete,
      readings,
    },
    vehicles,
    needsWheelchairVehicle: Boolean(input.needs.requiresWheelchairAccessible),
    priceLimits,
    providers,
    budget,
  });

  const parkPoints = new Map(
    carParkFeed.parks.map((park) => [
      park.facilityId,
      { latitude: park.latitude ?? NaN, longitude: park.longitude ?? NaN },
    ]),
  );
  const map = buildTransportMap({
    destination,
    arriveAt: input.arriveAt,
    venue,
    carParks: {
      enabled: carParksEnabled,
      failed: carParkFeed.failed,
      incomplete: carParkFeed.incomplete,
      located: nearestCarParks(carParkFeed.parks, destination.point, now, {
        limit: MAP_CARPARK_LIMIT,
      }).flatMap((reading) => {
        const point = parkPoints.get(reading.facilityId);
        return point && isValidPoint(point) ? [{ reading, point }] : [];
      }),
    },
    access,
  });

  // Coordinates stay on the server: the map gets metres from the destination.
  const { point: _point, ...publicDestination } = destination;
  return {
    ok: true,
    destination: publicDestination,
    arriveAt: input.arriveAt.toISOString(),
    generatedAt: now.toISOString(),
    summary: summariseLedger(rows),
    rows,
    carParks: {
      enabled: carParksEnabled,
      failed: carParkFeed.failed,
      incomplete: carParkFeed.incomplete,
      readings,
    },
    venue,
    vehicleOffers: (vehicles.value ?? []).map(
      ({ organisationName, vehicleCount }) => ({
        organisationName,
        vehicleCount,
      }),
    ),
    priceLimits: (priceLimits.value ?? []).map(
      ({ code, name, unit, priceLimitCents }) => ({
        code,
        name,
        unit,
        priceLimitCents,
      }),
    ),
    providers: providers.value?.providers ?? [],
    map,
  };
}
