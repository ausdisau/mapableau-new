import { ABS_LGA_2021_SOURCE } from "./atlas-source";
import type {
  AtlasBoundaryMatch,
  AtlasGeographyAssociation,
} from "./atlas-types";
import type {
  CommunityAreaId,
  CommunityInfrastructureFeature,
  CommunitySnapshot,
} from "./types";

export type AtlasAssociationsSidecar = {
  schemaVersion: 1;
  /** Exact anchor to the existing OSM artifact, not a new source retrieval. */
  sourceSnapshotGeneratedAt: string;
  boundarySourceId: "abs-asgs3-lga2021";
  geographyType: "LGA";
  geographyVintage: 2021;
  boundaryRetrievedAt: string;
  areas: Partial<
    Record<
      CommunityAreaId,
      {
        retrievedAt: string;
        osmBaseTimestamp: string | null;
        inputElementCount: number;
        featureCount: number;
        associations: Record<string, AtlasGeographyAssociation>;
      }
    >
  >;
};

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sourceMatches(value: Record<string, unknown>): boolean {
  return (
    value.boundarySourceId === ABS_LGA_2021_SOURCE.id &&
    value.geographyType === ABS_LGA_2021_SOURCE.geographyType &&
    value.geographyVintage === ABS_LGA_2021_SOURCE.geographyVintage &&
    value.boundaryRetrievedAt === ABS_LGA_2021_SOURCE.retrievedAt
  );
}

function validMatch(value: unknown): value is AtlasBoundaryMatch {
  return (
    record(value) &&
    typeof value.code === "string" &&
    /^\d{5}$/.test(value.code) &&
    typeof value.name === "string" &&
    value.name.length > 0 &&
    value.name.length <= 80 &&
    value.name.trim() === value.name &&
    !/[\u0000-\u001f\u007f]/.test(value.name) &&
    typeof value.sourceObjectId === "number" &&
    Number.isSafeInteger(value.sourceObjectId) &&
    value.sourceObjectId > 0 &&
    value.dataByRegionUrl ===
      `https://dbr.abs.gov.au/region.html?lyr=lga&rgn=${value.code}`
  );
}

function validAssociation(
  value: unknown,
  feature: CommunityInfrastructureFeature,
): value is AtlasGeographyAssociation {
  if (
    !record(value) ||
    !sourceMatches(value) ||
    value.method !== "display_point_in_polygon" ||
    typeof value.status !== "string" ||
    !["matched", "ambiguous", "unmatched"].includes(value.status) ||
    !Array.isArray(value.coordinate) ||
    value.coordinate.length !== 2 ||
    !value.coordinate.every(
      (entry) => typeof entry === "number" && Number.isFinite(entry),
    ) ||
    value.coordinate[0] !== feature.geometry.coordinates[0] ||
    value.coordinate[1] !== feature.geometry.coordinates[1] ||
    !Array.isArray(value.matches) ||
    value.matches.length > 6 ||
    !value.matches.every(validMatch)
  )
    return false;
  const matches = value.matches as AtlasBoundaryMatch[];
  if (
    (value.status === "matched" && matches.length !== 1) ||
    (value.status === "unmatched" && matches.length !== 0) ||
    (value.status === "ambiguous" && matches.length === 0) ||
    new Set(matches.map((match) => match.code)).size !== matches.length ||
    new Set(matches.map((match) => match.sourceObjectId)).size !==
      matches.length
  )
    return false;
  return true;
}

function copyAssociation(
  value: AtlasGeographyAssociation,
): AtlasGeographyAssociation {
  return {
    status: value.status,
    method: value.method,
    coordinate: [value.coordinate[0], value.coordinate[1]],
    matches: value.matches.map((match) => ({
      code: match.code,
      name: match.name,
      sourceObjectId: match.sourceObjectId,
      dataByRegionUrl: match.dataByRegionUrl,
    })),
    geographyType: value.geographyType,
    geographyVintage: value.geographyVintage,
    boundarySourceId: value.boundarySourceId,
    boundaryRetrievedAt: value.boundaryRetrievedAt,
  };
}

/**
 * Attach separately derived ABS context only to the exact source snapshot.
 * Existing embedded associations are authoritative, including incompatible ones:
 * the context reader may reject them, but this overlay never replaces them.
 * Facility fields and retrieval dates are shared unchanged; accepted associations
 * and their containing feature/properties objects are cloned without mutation.
 */
export function applyAtlasAssociations(
  snapshot: CommunitySnapshot,
  rawSidecar: unknown,
): CommunitySnapshot {
  const output: CommunitySnapshot = {
    ...snapshot,
    areas: { ...snapshot.areas },
  };
  if (
    snapshot.schemaVersion !== "1.0.0" ||
    typeof snapshot.generatedAt !== "string" ||
    !Number.isFinite(Date.parse(snapshot.generatedAt)) ||
    !record(rawSidecar) ||
    rawSidecar.schemaVersion !== 1 ||
    rawSidecar.sourceSnapshotGeneratedAt !== snapshot.generatedAt ||
    !sourceMatches(rawSidecar) ||
    !record(rawSidecar.areas)
  )
    return output;

  for (const [areaId, area] of Object.entries(snapshot.areas)) {
    if (!area || !Array.isArray(area.features)) continue;
    const rawArea = rawSidecar.areas[areaId];
    if (
      !record(rawArea) ||
      rawArea.retrievedAt !== area.retrievedAt ||
      rawArea.osmBaseTimestamp !== area.osmBaseTimestamp ||
      !Number.isSafeInteger(rawArea.inputElementCount) ||
      rawArea.inputElementCount !== area.inputElementCount ||
      !Number.isSafeInteger(rawArea.featureCount) ||
      rawArea.featureCount !== area.features.length ||
      !record(rawArea.associations)
    )
      continue;
    const associations = rawArea.associations;
    const ids = area.features.map((feature) => feature.id);
    if (
      Object.keys(associations).length !== area.features.length ||
      new Set(ids).size !== ids.length ||
      !ids.every(
        (id) =>
          typeof id === "string" &&
          Object.prototype.hasOwnProperty.call(associations, id),
      )
    )
      continue;
    output.areas[areaId as CommunityAreaId] = {
      ...area,
      features: area.features.map((feature) => {
        if (
          Object.prototype.hasOwnProperty.call(
            feature.properties,
            "statisticalGeography",
          ) ||
          feature.properties.id !== feature.id ||
          feature.properties.area !== areaId ||
          feature.properties.source?.retrievedAt !== area.retrievedAt
        )
          return feature;
        const association = associations[feature.id];
        if (!validAssociation(association, feature)) return feature;
        return {
          ...feature,
          properties: {
            ...feature.properties,
            statisticalGeography: copyAssociation(association),
          },
        };
      }),
    };
  }
  return output;
}
