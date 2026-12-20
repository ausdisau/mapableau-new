import type { GeoPoint } from "./types";

const EARTH_RADIUS_M = 6_371_000;

function toRadians(degrees: number) {
  return (degrees * Math.PI) / 180;
}

/** Great-circle distance in metres. */
export function distanceMetres(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLng = toRadians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.latitude)) *
      Math.cos(toRadians(b.latitude)) *
      Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function isValidPoint(
  point: Partial<GeoPoint> | null | undefined,
): point is GeoPoint {
  return (
    !!point &&
    typeof point.latitude === "number" &&
    typeof point.longitude === "number" &&
    Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude) &&
    Math.abs(point.latitude) <= 90 &&
    Math.abs(point.longitude) <= 180 &&
    // (0, 0) is how several feeds say "no location".
    !(point.latitude === 0 && point.longitude === 0)
  );
}

/** A rough box around a point, for a cheap database pre-filter. */
export function boundingBox(centre: GeoPoint, radiusMetres: number) {
  const latDelta = (radiusMetres / EARTH_RADIUS_M) * (180 / Math.PI);
  const lngDelta =
    latDelta / Math.max(0.01, Math.cos(toRadians(centre.latitude)));
  return {
    minLatitude: centre.latitude - latDelta,
    maxLatitude: centre.latitude + latDelta,
    minLongitude: centre.longitude - lngDelta,
    maxLongitude: centre.longitude + lngDelta,
  };
}

/** "350 m" or "2.4 km". */
export function formatDistance(metres: number): string {
  if (metres < 1000) return `${Math.max(10, Math.round(metres / 10) * 10)} m`;
  return `${(metres / 1000).toFixed(metres < 10_000 ? 1 : 0)} km`;
}
