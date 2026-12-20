/**
 * Published Access Graph places near the destination that matter for getting
 * in: accessible parking, drop-off and pick-up points, accessible toilets and
 * step-free entrances. Read-only, bounded, and only places already public on
 * MapAble. No person's location is read or returned.
 */
import { prisma } from "@/lib/prisma";

import { boundingBox, distanceMetres, isValidPoint } from "./geo";
import type { GeoPoint } from "./types";

export const NEARBY_ACCESS_RADIUS_M = 1500;
/** Database rows read before the exact distance cut; keeps the query cheap. */
const MAX_ROWS = 200;

export const MAPPED_ACCESS_FEATURES = [
  "accessible_parking",
  "accessible_dropoff",
  "accessible_toilet",
  "changing_places",
  "step_free_entry",
] as const;

export type MappedAccessFeature = (typeof MAPPED_ACCESS_FEATURES)[number];

/** Categories that are themselves a mapped feature. */
const MAPPED_CATEGORIES = ["public_toilet", "accessible_pickup_point"] as const;

export type NearbyAccessPlace = {
  id: string;
  name: string;
  category: string;
  point: GeoPoint;
  distanceMetres: number;
  features: MappedAccessFeature[];
  /** Access Graph confidence for the place as a whole. */
  confidence: string;
};

export type NearbyAccessResult = {
  places: NearbyAccessPlace[];
  /**
   * Whether places were left out, and which: "farther" when only the furthest
   * were cut by the place limit; "unordered" when the row bound was hit, so
   * any nearby place may be missing.
   */
  incomplete: false | "farther" | "unordered";
};

const PLACE_SELECT = {
  id: true,
  name: true,
  category: true,
  confidence: true,
  location: { select: { latitude: true, longitude: true } },
  features: { select: { type: true } },
} as const;

/**
 * Nearby places with mapped features. `destinationId` makes sure the chosen
 * place is read even when the row bound would cut it, so its own toilets and
 * entrances are on the map; the map model gives way to anything the venue
 * published itself.
 */
export async function findNearbyAccessPlaces(
  centre: GeoPoint,
  options: { limit?: number; destinationId?: string | null } = {},
): Promise<NearbyAccessResult> {
  if (!isValidPoint(centre)) return { places: [], incomplete: false };
  const box = boundingBox(centre, NEARBY_ACCESS_RADIUS_M);
  const rows = await prisma.accessPlace.findMany({
    where: {
      status: "published",
      location: {
        is: {
          latitude: { gte: box.minLatitude, lte: box.maxLatitude },
          longitude: { gte: box.minLongitude, lte: box.maxLongitude },
        },
      },
      OR: [
        { features: { some: { type: { in: [...MAPPED_ACCESS_FEATURES] } } } },
        { category: { in: [...MAPPED_CATEGORIES] } },
      ],
    },
    orderBy: { id: "asc" },
    take: MAX_ROWS + 1,
    select: PLACE_SELECT,
  });
  const read = rows.slice(0, MAX_ROWS);
  if (
    options.destinationId &&
    !read.some((row) => row.id === options.destinationId)
  ) {
    const own = await prisma.accessPlace.findFirst({
      where: { id: options.destinationId, status: "published" },
      select: PLACE_SELECT,
    });
    if (own) read.push(own);
  }

  const limit = options.limit ?? 30;
  const mapped = new Set<string>(MAPPED_ACCESS_FEATURES);
  const within = read
    .flatMap((row): NearbyAccessPlace[] => {
      if (!row.location) return [];
      const point = {
        latitude: row.location.latitude,
        longitude: row.location.longitude,
      };
      if (!isValidPoint(point)) return [];
      const distance = distanceMetres(centre, point);
      if (distance > NEARBY_ACCESS_RADIUS_M) return [];
      const features = row.features
        .map((feature) => feature.type as string)
        .filter((type): type is MappedAccessFeature => mapped.has(type));
      if (
        features.length === 0 &&
        !(MAPPED_CATEGORIES as readonly string[]).includes(row.category)
      ) {
        return [];
      }
      return [
        {
          id: row.id,
          name: row.name,
          category: row.category,
          point,
          distanceMetres: distance,
          features,
          confidence: row.confidence,
        },
      ];
    })
    .sort((a, b) => a.distanceMetres - b.distanceMetres);

  return {
    places: within.slice(0, limit),
    incomplete:
      rows.length > MAX_ROWS
        ? "unordered"
        : within.length > limit
          ? "farther"
          : false,
  };
}
