/** Maintainer-only ABS geography validation and lookup. No raw data imports. */
import { ABS_LGA_2021_SOURCE } from "./atlas-source";
import type {
  AtlasBoundaryMatch,
  AtlasGeographyAssociation,
} from "./atlas-types";
import {
  BOUNDARY_EDGE_EPSILON,
  boundaryBounds,
  boundaryCoordinate,
  boundaryTimestamp,
  insideBounds,
  parseBoundaryPolygons,
  polygonPosition,
  type BoundaryBounds,
  type BoundaryPolygon,
} from "./boundary-geometry";

const SERVICE_URL =
  "https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/LGA/MapServer";
const QUERY_BOUNDS: BoundaryBounds = [150.675, -33.835, 151.025, -33.735];
const SOURCE_FIELDS =
  "objectid,lga_code_2021,lga_name_2021,state_code_2021,state_name_2021,asgs_loci_uri_2021";
// Source identities observed in this bounded 2021 extract, not a council crosswalk.
const EXPECTED_NAMES: Record<string, string> = {
  "10750": "Blacktown",
  "12380": "Cumberland",
  "12850": "Fairfield",
  "16260": "Parramatta",
  "16350": "Penrith",
  "17420": "The Hills Shire",
};
const MAX_VERTICES = 100_000;
const MAX_BOUNDARY_BYTES = 4_000_000;

export const ATLAS_EDGE_EPSILON = BOUNDARY_EDGE_EPSILON;

type AtlasBoundary = {
  match: AtlasBoundaryMatch;
  polygons: BoundaryPolygon[];
};

export type AtlasBoundarySnapshot = {
  retrievedAt: string;
  queryBounds: BoundaryBounds;
  boundaries: AtlasBoundary[];
};

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid atlas boundary object");
  return value as Record<string, unknown>;
}

function validateQueryUrl(
  value: unknown,
  expected: Record<string, string>,
): void {
  if (typeof value !== "string")
    throw new Error("Invalid atlas boundary query URL");
  const url = new URL(value);
  const keys = [...url.searchParams.keys()];
  if (
    `${url.origin}${url.pathname}` !== `${SERVICE_URL}/0/query` ||
    url.hash ||
    url.username ||
    url.password ||
    keys.length !== Object.keys(expected).length ||
    keys.some((key) => url.searchParams.getAll(key).length !== 1) ||
    Object.entries(expected).some(
      ([key, expectedValue]) => url.searchParams.get(key) !== expectedValue,
    )
  )
    throw new Error("Invalid atlas boundary query URL or scope");
}

/**
 * Validate exact source bytes through the caller's integrity values and receipt.
 * ABS boundaries represent statistical geography; they do not establish current
 * legal boundaries, council responsibility, source accuracy or facility access.
 */
export function parseAtlasBoundarySnapshot(
  raw: unknown,
  rawReceipt: unknown,
  integrity: { byteLength: number; sha256: string },
): AtlasBoundarySnapshot {
  const data = object(raw);
  const receipt = object(rawReceipt);
  const query = object(receipt.queryParameters);
  const countCheck = object(receipt.sourceCountCheck);
  if (
    receipt.schemaVersion !== 1 ||
    receipt.sourceId !== ABS_LGA_2021_SOURCE.id ||
    receipt.serviceUrl !== SERVICE_URL ||
    receipt.layerUrl !== ABS_LGA_2021_SOURCE.url ||
    receipt.serviceItemId !== ABS_LGA_2021_SOURCE.serviceItemId ||
    receipt.geographyType !== "LGA" ||
    receipt.geographyVintage !== 2021 ||
    receipt.geographyPurpose !== "statistical" ||
    receipt.sourceSpatialReference !== 3857 ||
    receipt.requestedOutputSpatialReference !== 4326 ||
    receipt.licence !== ABS_LGA_2021_SOURCE.licence ||
    receipt.licenceUrl !== ABS_LGA_2021_SOURCE.licenceUrl ||
    receipt.attribution !== ABS_LGA_2021_SOURCE.attribution ||
    receipt.httpStatus !== 200
  )
    throw new Error(
      "Invalid atlas boundary source receipt or geography vintage",
    );
  if (
    !Number.isSafeInteger(integrity.byteLength) ||
    integrity.byteLength < 1 ||
    integrity.byteLength > MAX_BOUNDARY_BYTES ||
    receipt.byteLength !== integrity.byteLength ||
    typeof receipt.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(receipt.sha256) ||
    receipt.sha256 !== integrity.sha256
  )
    throw new Error("Atlas boundary receipt integrity mismatch");
  if (
    data.type !== "FeatureCollection" ||
    !Array.isArray(data.features) ||
    data.features.length < 1 ||
    data.features.length > Object.keys(EXPECTED_NAMES).length ||
    data.features.length !== receipt.featureCount ||
    data.features.length !== countCheck.count ||
    "error" in data ||
    "error" in countCheck ||
    data.exceededTransferLimit === true ||
    countCheck.exceededTransferLimit === true ||
    "crs" in data
  )
    throw new Error("Missing, malformed or truncated atlas boundaries");

  const queryBounds = boundaryBounds(receipt.inputEnvelopeWgs84, "atlas");
  if (queryBounds.some((value, index) => value !== QUERY_BOUNDS[index]))
    throw new Error("Invalid atlas boundary query scope");
  const expectedQuery = {
    f: "geojson",
    geometry: queryBounds.join(","),
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: SOURCE_FIELDS,
    returnGeometry: "true",
    outSR: "4326",
    orderByFields: "lga_code_2021",
    resultRecordCount: "100",
  };
  if (
    Object.keys(query).length !== Object.keys(expectedQuery).length ||
    Object.entries(expectedQuery).some(([key, value]) => query[key] !== value)
  )
    throw new Error("Invalid atlas boundary query scope");
  validateQueryUrl(receipt.queryUrl, expectedQuery);
  validateQueryUrl(receipt.sourceCountCheckUrl, {
    f: "json",
    geometry: queryBounds.join(","),
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    returnGeometry: "true",
    outSR: "4326",
    returnCountOnly: "true",
  });
  const retrievedAt = boundaryTimestamp(receipt.retrievedAt, "atlas");
  if (retrievedAt !== ABS_LGA_2021_SOURCE.retrievedAt)
    throw new Error(
      "Atlas boundary retrieval metadata mismatch; update source bytes, receipt and public source metadata together",
    );
  const seenCodes = new Set<string>();
  const seenObjects = new Set<number>();
  const vertexBudget = { count: 0, max: MAX_VERTICES };
  const boundaries = data.features.map((entry): AtlasBoundary => {
    const feature = object(entry);
    const properties = object(feature.properties);
    const geometry = object(feature.geometry);
    const code = properties.lga_code_2021;
    const name = properties.lga_name_2021;
    const sourceObjectId = properties.objectid;
    if (
      feature.type !== "Feature" ||
      typeof code !== "string" ||
      !Object.prototype.hasOwnProperty.call(EXPECTED_NAMES, code) ||
      name !== EXPECTED_NAMES[code] ||
      typeof name !== "string" ||
      properties.state_code_2021 !== "1" ||
      properties.state_name_2021 !== "New South Wales" ||
      properties.asgs_loci_uri_2021 !==
        `http://linked.data.gov.au/dataset/asgsed3/LGA2021/${code}` ||
      typeof sourceObjectId !== "number" ||
      !Number.isSafeInteger(sourceObjectId) ||
      sourceObjectId < 1 ||
      feature.id !== sourceObjectId
    )
      throw new Error("Invalid atlas boundary identity or geography vintage");
    if (seenCodes.has(code) || seenObjects.has(sourceObjectId))
      throw new Error("Duplicate atlas boundary identity");
    seenCodes.add(code);
    seenObjects.add(sourceObjectId);
    const polygons = parseBoundaryPolygons(geometry, vertexBudget, "atlas");
    if (
      !polygons.some(
        ({ bounds: [w, s, e, n] }) =>
          e >= queryBounds[0] &&
          w <= queryBounds[2] &&
          n >= queryBounds[1] &&
          s <= queryBounds[3],
      )
    )
      throw new Error("Atlas boundary does not intersect the query scope");
    return {
      match: {
        code,
        name,
        sourceObjectId,
        dataByRegionUrl: `https://dbr.abs.gov.au/region.html?lyr=lga&rgn=${code}`,
      },
      polygons,
    };
  });
  return { retrievedAt, queryBounds, boundaries };
}

/** Match each displayed source point independently of the NSW council join. */
export function atlasGeographyForPoint(
  rawPoint: unknown,
  snapshot: AtlasBoundarySnapshot,
): AtlasGeographyAssociation {
  const point = boundaryCoordinate(rawPoint, "atlas");
  if (!insideBounds(point, snapshot.queryBounds))
    throw new Error("Display point outside atlas boundary query envelope");
  const matches: AtlasBoundaryMatch[] = [];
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
  matches.sort((a, b) => a.code.localeCompare(b.code));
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
    geographyType: "LGA",
    geographyVintage: 2021,
    boundarySourceId: ABS_LGA_2021_SOURCE.id,
    boundaryRetrievedAt: snapshot.retrievedAt,
  };
}
