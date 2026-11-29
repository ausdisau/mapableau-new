/** Maintainer-only boundary validation and point lookup. No runtime data imports. */
import {
  BOUNDARY_EDGE_EPSILON,
  boundaryBounds,
  boundaryCoordinate,
  boundaryTimestamp,
  insideBounds,
  parseBoundaryPolygons,
  polygonPosition,
  type BoundaryBounds as Bounds,
  type BoundaryPolygon as Polygon,
} from "./boundary-geometry";
import type {
  CouncilBoundaryMatch,
  CouncilJurisdiction,
} from "./council-types";

const SOURCE_URL =
  "https://portal.spatial.nsw.gov.au/server/rest/services/NSW_Administrative_Boundaries_Theme_multiCRS/FeatureServer/8";
const COUNCIL_IDS: Record<string, string> = {
  "CITY OF PARRAMATTA": "city_of_parramatta",
  CUMBERLAND: "cumberland_city",
  BLACKTOWN: "blacktown_city",
  PENRITH: "penrith_city",
  FAIRFIELD: "fairfield_city",
  "THE HILLS SHIRE": "the_hills_shire",
};

const MAX_FEATURES = 32;
const MAX_VERTICES = 100_000;
const MAX_BOUNDARY_BYTES = 4_000_000;
/** Floating-point comparison tolerance in degrees, not a GPS accuracy buffer. */
export const COUNCIL_EDGE_EPSILON = BOUNDARY_EDGE_EPSILON;

type Boundary = { match: CouncilBoundaryMatch; polygons: Polygon[] };

export type CouncilBoundarySnapshot = {
  retrievedAt: string;
  queryBounds: Bounds;
  boundaries: Boundary[];
};

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid council boundary object");
  return value as Record<string, unknown>;
}

/**
 * Pure, bounded structural validation of the official immutable extract.
 * The caller supplies byte length and SHA-256 calculated from the original bytes.
 * This is not a survey-accuracy or full cadastral-topology certification.
 */
export function parseCouncilBoundarySnapshot(
  raw: unknown,
  rawReceipt: unknown,
  integrity: { byteLength: number; sha256: string },
): CouncilBoundarySnapshot {
  const data = object(raw);
  const receipt = object(rawReceipt);
  const countCheck = object(receipt.sourceCountCheck);
  const query = object(receipt.queryParameters);
  if (
    receipt.serviceUrl !== SOURCE_URL ||
    receipt.sourceSpatialReference !== 7844 ||
    receipt.requestedOutputSpatialReference !== 4326 ||
    receipt.licence !== "CC-BY-4.0" ||
    receipt.licenceUrl !== "https://creativecommons.org/licenses/by/4.0/" ||
    receipt.httpStatus !== 200 ||
    query.inSR !== "4326" ||
    query.outSR !== "4326" ||
    query.geometryType !== "esriGeometryEnvelope" ||
    query.spatialRel !== "esriSpatialRelIntersects" ||
    query.returnGeometry !== "true" ||
    query.f !== "geojson"
  )
    throw new Error("Invalid council boundary source receipt");
  if (
    !Number.isSafeInteger(integrity.byteLength) ||
    integrity.byteLength < 1 ||
    integrity.byteLength > MAX_BOUNDARY_BYTES ||
    receipt.byteLength !== integrity.byteLength ||
    typeof receipt.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(receipt.sha256) ||
    receipt.sha256 !== integrity.sha256
  )
    throw new Error("Council boundary receipt integrity mismatch");
  if (
    data.type !== "FeatureCollection" ||
    !Array.isArray(data.features) ||
    data.features.length < 1 ||
    data.features.length > MAX_FEATURES ||
    data.features.length !== receipt.featureCount ||
    data.features.length !== countCheck.count ||
    "error" in data ||
    "error" in countCheck ||
    data.exceededTransferLimit === true ||
    countCheck.exceededTransferLimit === true ||
    "crs" in data
  )
    throw new Error("Missing, malformed or truncated council boundaries");
  const queryBounds = boundaryBounds(receipt.inputEnvelopeWgs84, "council");
  if (query.geometry !== queryBounds.join(",") || query.where !== "1=1")
    throw new Error("Invalid council boundary query scope");
  const retrievedAt = boundaryTimestamp(receipt.retrievedAt, "council");
  const seenIds = new Set<string>();
  const seenObjects = new Set<number>();
  const seenCouncils = new Set<string>();
  const vertexBudget = { count: 0, max: MAX_VERTICES };

  const boundaries = data.features.map((entry): Boundary => {
    const feature = object(entry);
    const properties = object(feature.properties);
    const geometry = object(feature.geometry);
    const sourceName = properties.lganame;
    if (
      feature.type !== "Feature" ||
      typeof sourceName !== "string" ||
      !Object.prototype.hasOwnProperty.call(COUNCIL_IDS, sourceName) ||
      typeof properties.councilname !== "string" ||
      !/^[A-Z][A-Z '\-]{1,79}$/.test(properties.councilname) ||
      typeof properties.OBJECTID !== "number" ||
      !Number.isSafeInteger(properties.OBJECTID) ||
      properties.OBJECTID < 1 ||
      feature.id !== properties.OBJECTID ||
      typeof properties.abscode !== "number" ||
      !Number.isSafeInteger(properties.abscode) ||
      properties.abscode < 0 ||
      typeof properties.shapeuuid !== "string" ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(
        properties.shapeuuid,
      )
    )
      throw new Error("Invalid or unmapped council boundary identity");
    const councilId = COUNCIL_IDS[sourceName];
    if (
      seenIds.has(properties.shapeuuid) ||
      seenObjects.has(properties.OBJECTID) ||
      seenCouncils.has(councilId)
    )
      throw new Error("Duplicate council boundary identity");
    seenIds.add(properties.shapeuuid);
    seenObjects.add(properties.OBJECTID);
    seenCouncils.add(councilId);

    const polygons = parseBoundaryPolygons(geometry, vertexBudget, "council");
    return {
      match: {
        councilId,
        councilName: properties.councilname
          .toLowerCase()
          .replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
          .replace(/\bOf\b/g, "of"),
        sourceFeatureId: properties.shapeuuid,
        sourceObjectId: properties.OBJECTID,
        sourceCode: properties.abscode,
      },
      polygons,
    };
  });
  return { retrievedAt, queryBounds, boundaries };
}

/**
 * Match the displayed point only, including approximate OSM bounding-box centres.
 * Any outer/hole edge touch or multiple matches needs review. The numerical edge
 * tolerance does not cover source positional uncertainty or an entire facility.
 */
export function councilJurisdictionForPoint(
  rawPoint: unknown,
  snapshot: CouncilBoundarySnapshot,
): CouncilJurisdiction {
  const point = boundaryCoordinate(rawPoint, "council");
  if (!insideBounds(point, snapshot.queryBounds))
    throw new Error("Display point outside council boundary query envelope");
  const matches: CouncilBoundaryMatch[] = [];
  let touchesBoundary = false;
  for (const boundary of snapshot.boundaries) {
    const positions = boundary.polygons.map((polygon) =>
      polygonPosition(point, polygon),
    );
    if (positions.some((position) => position !== "outside")) {
      matches.push({ ...boundary.match });
      if (positions.includes("boundary")) touchesBoundary = true;
    }
  }
  matches.sort((a, b) => a.councilId.localeCompare(b.councilId));
  return {
    status:
      touchesBoundary || matches.length > 1
        ? "ambiguous"
        : matches.length === 1
          ? "matched"
          : "unmatched",
    method: "display_point_in_polygon",
    coordinate: point,
    matches,
    boundarySourceId: "nsw-spatial-services-lga",
    boundaryRetrievedAt: snapshot.retrievedAt,
    assetOwnership: "not_established",
  };
}
