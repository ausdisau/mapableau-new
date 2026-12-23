/** Maintainer-only, bounded polygon primitives. No source or runtime data imports. */
export type BoundaryCoordinate = [number, number];
export type BoundaryBounds = [number, number, number, number];
type Ring = BoundaryCoordinate[];
export type BoundaryPolygon = { rings: Ring[]; bounds: BoundaryBounds };
type Position = "inside" | "outside" | "boundary";

/** Floating-point comparison tolerance in degrees, not a GPS accuracy buffer. */
export const BOUNDARY_EDGE_EPSILON = 1e-10;

export function boundaryCoordinate(
  value: unknown,
  source: string,
): BoundaryCoordinate {
  if (
    !Array.isArray(value) ||
    value.length !== 2 ||
    typeof value[0] !== "number" ||
    typeof value[1] !== "number" ||
    !Number.isFinite(value[0]) ||
    !Number.isFinite(value[1]) ||
    value[0] < -180 ||
    value[0] > 180 ||
    value[1] < -90 ||
    value[1] > 90
  )
    throw new Error(`Invalid ${source} boundary WGS84 coordinate`);
  return [value[0], value[1]];
}

export function boundaryBounds(value: unknown, source: string): BoundaryBounds {
  if (!Array.isArray(value) || value.length !== 4)
    throw new Error(`Invalid ${source} query envelope`);
  const [west, south] = boundaryCoordinate(value.slice(0, 2), source);
  const [east, north] = boundaryCoordinate(value.slice(2, 4), source);
  if (west >= east || south >= north || east - west > 180)
    throw new Error(`Invalid ${source} query envelope`);
  return [west, south, east, north];
}

export function insideBounds(
  [x, y]: BoundaryCoordinate,
  [w, s, e, n]: BoundaryBounds,
): boolean {
  return (
    x >= w - BOUNDARY_EDGE_EPSILON &&
    x <= e + BOUNDARY_EDGE_EPSILON &&
    y >= s - BOUNDARY_EDGE_EPSILON &&
    y <= n + BOUNDARY_EDGE_EPSILON
  );
}

export function boundaryTimestamp(value: unknown, source: string): string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(
      value,
    ) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(`${value.slice(0, 10)}T00:00:00Z`).toISOString().slice(0, 10) !==
      value.slice(0, 10)
  )
    throw new Error(`Invalid ${source} boundary retrieval time`);
  return value;
}

/** Validate rings without changing precision, winding, or polygon structure. */
export function parseBoundaryPolygons(
  geometry: Record<string, unknown>,
  vertexBudget: { count: number; max: number },
  source: string,
): BoundaryPolygon[] {
  const candidates =
    geometry.type === "Polygon"
      ? [geometry.coordinates]
      : geometry.type === "MultiPolygon"
        ? geometry.coordinates
        : null;
  if (
    !Array.isArray(candidates) ||
    candidates.length < 1 ||
    candidates.length > 64
  )
    throw new Error(`Invalid ${source} Polygon or MultiPolygon`);
  return candidates.map((candidate): BoundaryPolygon => {
    if (
      !Array.isArray(candidate) ||
      candidate.length < 1 ||
      candidate.length > 256
    )
      throw new Error(`Invalid ${source} polygon rings`);
    const polygonBounds: BoundaryBounds = [180, 90, -180, -90];
    const rings = candidate.map((value): Ring => {
      if (!Array.isArray(value) || value.length < 4)
        throw new Error(`Invalid ${source} polygon ring`);
      vertexBudget.count += value.length;
      if (vertexBudget.count > vertexBudget.max)
        throw new Error(`${source} boundary vertex limit exceeded`);
      const ring = value.map((point) => boundaryCoordinate(point, source));
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1])
        throw new Error(`Unclosed ${source} polygon ring`);
      let twiceArea = 0;
      for (let i = 0; i < ring.length - 1; i++) {
        const [x, y] = ring[i];
        const [nextX, nextY] = ring[i + 1];
        if (Math.abs(nextX - x) > 180)
          throw new Error(`Unsupported antimeridian ${source} ring`);
        twiceArea +=
          (x - first[0]) * (nextY - first[1]) -
          (nextX - first[0]) * (y - first[1]);
        polygonBounds[0] = Math.min(polygonBounds[0], x);
        polygonBounds[1] = Math.min(polygonBounds[1], y);
        polygonBounds[2] = Math.max(polygonBounds[2], x);
        polygonBounds[3] = Math.max(polygonBounds[3], y);
      }
      if (Math.abs(twiceArea) <= Number.EPSILON)
        throw new Error(`Degenerate ${source} polygon ring`);
      return ring;
    });
    return { rings, bounds: polygonBounds };
  });
}

function ringPosition([x, y]: BoundaryCoordinate, ring: Ring): Position {
  let inside = false;
  for (let i = 0; i < ring.length - 1; i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[i + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    const fraction =
      lengthSquared === 0
        ? 0
        : Math.max(
            0,
            Math.min(1, ((x - ax) * dx + (y - ay) * dy) / lengthSquared),
          );
    if (
      Math.hypot(x - (ax + fraction * dx), y - (ay + fraction * dy)) <=
      BOUNDARY_EDGE_EPSILON
    )
      return "boundary";
    if (ay > y !== by > y && x < (dx * (y - ay)) / dy + ax) inside = !inside;
  }
  return inside ? "inside" : "outside";
}

export function polygonPosition(
  point: BoundaryCoordinate,
  polygon: BoundaryPolygon,
): Position {
  if (!insideBounds(point, polygon.bounds)) return "outside";
  const outer = ringPosition(point, polygon.rings[0]);
  if (outer !== "inside") return outer;
  for (const hole of polygon.rings.slice(1)) {
    const position = ringPosition(point, hole);
    if (position === "boundary") return "boundary";
    if (position === "inside") return "outside";
  }
  return "inside";
}
