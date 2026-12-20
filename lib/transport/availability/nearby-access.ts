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
  /** More rows matched than were read, so some nearby places may be missing. */
  incomplete: boolean;
};

/**
 * Includes the destination itself when it is a place, so its own toilets and
 * entrances are on the map; the map model drops any duplicate of what the
 * venue published directly.
 */
export async function findNearbyAccessPlaces(
  centre: GeoPoint,
  options: { limit?: number } = {},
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
    select: {
      id: true,
      name: true,
      category: true,
      confidence: true,
      location: { select: { latitude: true, longitude: true } },
      features: { select: { type: true } },
    },
  });

  const limit = options.limit ?? 30;
  const mapped = new Set<string>(MAPPED_ACCESS_FEATURES);
  const within = rows
    .slice(0, MAX_ROWS)
    .flatMap((row): NearbyAccessPlace[] => {
      if (!row.location) return [];
      const point = {
        latitude: row.location.latitude,
        longitude: row.location.longitude,
      };
      if (!isValidPoint(point)) return [];
      const distance = distanceMetres(centre, point);
      if (distance > NEARBY_ACCESS_RADIUS_M) return [];
      return [
        {
          id: row.id,
          name: row.name,
          category: row.category,
          point,
          distanceMetres: distance,
          features: row.features
            .map((feature) => feature.type as string)
            .filter((type): type is MappedAccessFeature => mapped.has(type)),
          confidence: row.confidence,
        },
      ];
    })
    .sort((a, b) => a.distanceMetres - b.distanceMetres);

  return {
    places: within.slice(0, limit),
    // Cut short by the row bound, or by the number of places returned.
    incomplete: rows.length > MAX_ROWS || within.length > limit,
  };
}
