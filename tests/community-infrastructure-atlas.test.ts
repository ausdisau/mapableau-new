import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  ATLAS_EDGE_EPSILON,
  atlasGeographyForPoint,
  parseAtlasBoundarySnapshot,
} from "@/lib/access/community-infrastructure/atlas-geometry";
import { ABS_LGA_2021_SOURCE } from "@/lib/access/community-infrastructure/atlas-source";
import type { CommunitySnapshot } from "@/lib/access/community-infrastructure/types";

const directory = path.resolve("data/community-infrastructure");
const sourceReceipt = JSON.parse(
  readFileSync(
    path.join(directory, "abs-lga-2021-boundaries-receipt.json"),
    "utf8",
  ),
);
const outer = [
  [150.7, -33.82],
  [150.9, -33.82],
  [150.9, -33.75],
  [150.7, -33.75],
  [150.7, -33.82],
];
const hole = [
  [150.75, -33.8],
  [150.85, -33.8],
  [150.85, -33.76],
  [150.75, -33.76],
  [150.75, -33.8],
];

function feature(
  coordinates: unknown = [outer],
  type = "Polygon",
  code = "16260",
  name = "Parramatta",
  objectid = 91,
) {
  return {
    type: "Feature",
    id: objectid,
    properties: {
      objectid,
      lga_code_2021: code,
      lga_name_2021: name,
      state_code_2021: "1",
      state_name_2021: "New South Wales",
      asgs_loci_uri_2021: `http://linked.data.gov.au/dataset/asgsed3/LGA2021/${code}`,
    },
    geometry: { type, coordinates },
  };
}

function fixture(features = [feature()]) {
  const data = { type: "FeatureCollection", features };
  const bytes = Buffer.from(JSON.stringify(data));
  const integrity = {
    byteLength: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
  const receipt = {
    ...structuredClone(sourceReceipt),
    ...integrity,
    featureCount: features.length,
    sourceCountCheck: { count: features.length },
  };
  return { data, receipt, integrity };
}

function parsed(features = [feature()]) {
  const { data, receipt, integrity } = fixture(features);
  return parseAtlasBoundarySnapshot(data, receipt, integrity);
}

describe("independent ABS statistical geography association", () => {
  it("preserves exact ABS code and vintage without inventing a council crosswalk", () => {
    const result = atlasGeographyForPoint([150.72, -33.78], parsed());
    expect(result).toEqual({
      status: "matched",
      method: "display_point_in_polygon",
      coordinate: [150.72, -33.78],
      matches: [
        {
          code: "16260",
          name: "Parramatta",
          sourceObjectId: 91,
          dataByRegionUrl:
            "https://dbr.abs.gov.au/region.html?lyr=lga&rgn=16260",
        },
      ],
      geographyType: "LGA",
      geographyVintage: 2021,
      boundarySourceId: "abs-asgs3-lga2021",
      boundaryRetrievedAt: sourceReceipt.retrievedAt,
    });
    expect(result.matches[0]).not.toHaveProperty("councilId");
    expect(result).not.toHaveProperty("population");
    expect(result).not.toHaveProperty("assetOwnership");
    expect(result).not.toHaveProperty("confidence");
  });

  it("excludes holes regardless of winding", () => {
    for (const rings of [
      [outer, hole],
      [[...outer].reverse(), [...hole].reverse()],
    ]) {
      const snapshot = parsed([feature(rings)]);
      expect(atlasGeographyForPoint([150.72, -33.78], snapshot).status).toBe(
        "matched",
      );
      expect(atlasGeographyForPoint([150.8, -33.78], snapshot)).toMatchObject({
        status: "unmatched",
        matches: [],
      });
    }
  });

  it.each([
    [150.7, -33.78],
    [150.7, -33.82],
    [150.75, -33.78],
  ])("keeps outer edge, vertex and hole edge uncertain at %j", (x, y) => {
    const result = atlasGeographyForPoint(
      [x, y],
      parsed([feature([outer, hole])]),
    );
    expect(result.status).toBe("ambiguous");
    expect(result.matches).toHaveLength(1);
  });

  it("applies only numerical tolerance and does not create a location accuracy buffer", () => {
    const snapshot = parsed();
    expect(
      atlasGeographyForPoint([150.7 + ATLAS_EDGE_EPSILON / 2, -33.78], snapshot)
        .status,
    ).toBe("ambiguous");
    expect(
      atlasGeographyForPoint([150.7 + ATLAS_EDGE_EPSILON * 8, -33.78], snapshot)
        .status,
    ).toBe("matched");
  });

  it("handles separate MultiPolygon parts without duplicating an ABS identity", () => {
    const second = outer.map(([x, y]) => [x + 0.1, y]);
    const snapshot = parsed([
      feature([[outer, hole], [second]], "MultiPolygon"),
    ]);
    const result = atlasGeographyForPoint([150.95, -33.78], snapshot);
    expect(result.status).toBe("matched");
    expect(result.matches).toHaveLength(1);
  });

  it("keeps all candidate identities for a shared edge or overlapping interiors", () => {
    for (const [shift, longitude] of [
      [0.2, 150.9],
      [0.1, 150.85],
    ]) {
      const other = outer.map(([x, y]) => [x + shift, y]);
      const result = atlasGeographyForPoint(
        [longitude, -33.78],
        parsed([
          feature(),
          feature([other], "Polygon", "10750", "Blacktown", 10),
        ]),
      );
      expect(result.status).toBe("ambiguous");
      expect(result.matches.map(({ code }) => code)).toEqual([
        "10750",
        "16260",
      ]);
    }
  });

  it("distinguishes no match from an invalid or out-of-scope point", () => {
    const snapshot = parsed();
    expect(atlasGeographyForPoint([151, -33.74], snapshot)).toMatchObject({
      status: "unmatched",
      matches: [],
    });
    expect(() => atlasGeographyForPoint([150, -33.78], snapshot)).toThrow(
      "outside atlas boundary query envelope",
    );
    expect(() =>
      atlasGeographyForPoint([Number.NaN, -33.78], snapshot),
    ).toThrow("WGS84 coordinate");
  });
});

describe("ABS boundary source validation", () => {
  it("rejects valid receipt dates that drift from public source metadata", () => {
    const { data, receipt, integrity } = fixture();
    const changed = {
      ...receipt,
      retrievedAt: "2026-11-29T04:17:01.705475+00:00",
    };
    expect(Number.isFinite(Date.parse(changed.retrievedAt))).toBe(true);
    expect(() => parseAtlasBoundarySnapshot(data, changed, integrity)).toThrow(
      "Atlas boundary retrieval metadata mismatch; update source bytes, receipt and public source metadata together",
    );
  });

  it("rejects a changed checksum or length and oversized source bytes", () => {
    const { data, receipt, integrity } = fixture();
    for (const changed of [
      { ...integrity, sha256: "0".repeat(64) },
      { ...integrity, byteLength: integrity.byteLength + 1 },
      { ...integrity, byteLength: 4_000_001 },
    ])
      expect(() => parseAtlasBoundarySnapshot(data, receipt, changed)).toThrow(
        "integrity mismatch",
      );
  });

  it("rejects partial, empty, failed and non-WGS84 collections", () => {
    const { data, receipt, integrity } = fixture();
    for (const bad of [
      { ...data, exceededTransferLimit: true },
      { ...data, error: { message: "Query failed" } },
      { ...data, features: [] },
      { ...data, crs: { properties: { name: "EPSG:3857" } } },
    ])
      expect(() => parseAtlasBoundarySnapshot(bad, receipt, integrity)).toThrow(
        "truncated",
      );
    for (const sourceCountCheck of [
      { count: 2 },
      { count: 1, exceededTransferLimit: true },
      { count: 1, error: "failed" },
    ])
      expect(() =>
        parseAtlasBoundarySnapshot(
          data,
          { ...receipt, sourceCountCheck },
          integrity,
        ),
      ).toThrow("truncated");
  });

  it("requires the actual service, edition, licence, item and spatial references", () => {
    const { data, receipt, integrity } = fixture();
    for (const change of [
      { serviceUrl: "https://example.invalid/boundaries" },
      { layerUrl: receipt.layerUrl.replace("/0", "/1") },
      { serviceItemId: "wrong-item" },
      { geographyVintage: 2026 },
      { geographyPurpose: "administrative" },
      { geographyType: "SA2" },
      { sourceId: "abs-asgs4-lga2026" },
      { licence: "unknown" },
      { attribution: "Unknown source" },
      { sourceSpatialReference: 7844 },
      { requestedOutputSpatialReference: 3857 },
      { retrievedAt: "2026-02-31T00:00:00Z" },
      { retrievedAt: "not a date" },
    ])
      expect(() =>
        parseAtlasBoundarySnapshot(data, { ...receipt, ...change }, integrity),
      ).toThrow();
  });

  it("requires the bounded query and independent count query to agree", () => {
    const { data, receipt, integrity } = fixture();
    for (const change of [
      { inputEnvelopeWgs84: [150, -34, 152, -33] },
      { queryParameters: { ...receipt.queryParameters, outSR: "7844" } },
      { queryParameters: { ...receipt.queryParameters, where: "1=1" } },
      { queryUrl: `${receipt.queryUrl}&resultRecordCount=1` },
      { queryUrl: receipt.queryUrl.replace("ASGS2021", "ASGS2026") },
      { sourceCountCheckUrl: receipt.queryUrl },
    ])
      expect(() =>
        parseAtlasBoundarySnapshot(data, { ...receipt, ...change }, integrity),
      ).toThrow("query");
  });

  it("rejects duplicates, guessed codes, renamed identities and wrong-vintage identifiers", () => {
    expect(() => parsed([feature(), feature()])).toThrow("Duplicate");
    for (const properties of [
      { objectid: 0 },
      { lga_code_2021: "6260" },
      { lga_code_2021: "99999" },
      { lga_name_2021: "CITY OF PARRAMATTA" },
      { state_code_2021: "2" },
      {
        asgs_loci_uri_2021:
          "http://linked.data.gov.au/dataset/asgsed4/LGA2026/16260",
      },
    ]) {
      const bad = feature();
      Object.assign(bad.properties, properties);
      expect(() => parsed([bad])).toThrow("identity");
    }
  });

  it("rejects malformed polygons and bounds computational work", () => {
    const cases = [
      feature([outer.slice(0, 4)]),
      feature([
        [
          [150.7, -33.8],
          [150.8, -33.8],
          [150.9, -33.8],
          [150.7, -33.8],
        ],
      ]),
      feature([[...outer.slice(0, 2), [Number.NaN, -33.78], outer[0]]]),
      feature([[...outer.slice(0, 2), [181, -33.78], outer[0]]]),
      feature([outer], "LineString"),
      feature([], "MultiPolygon"),
      feature([outer.map(([x, y]) => [x - 10, y])]),
      feature([Array(100_001).fill([150.7, -33.8])]),
    ];
    for (const bad of cases) expect(() => parsed([bad])).toThrow();
  });
});

describe("shipped ABS geography snapshot", () => {
  const bytes = readFileSync(
    path.join(directory, "abs-lga-2021-boundaries.geojson"),
  );
  const raw = JSON.parse(bytes.toString("utf8"));
  const snapshot = parseAtlasBoundarySnapshot(raw, sourceReceipt, {
    byteLength: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  });

  it("pins six complete source polygons and consistent public source metadata", () => {
    expect(snapshot.boundaries.map(({ match }) => match.code)).toEqual([
      "10750",
      "12380",
      "12850",
      "16260",
      "16350",
      "17420",
    ]);
    expect(snapshot.boundaries).toHaveLength(
      sourceReceipt.sourceCountCheck.count,
    );
    expect(snapshot.retrievedAt).toBe(ABS_LGA_2021_SOURCE.retrievedAt);
    expect(sourceReceipt.geographyVintage).toBe(
      ABS_LGA_2021_SOURCE.geographyVintage,
    );
    expect(sourceReceipt.attribution).toBe(ABS_LGA_2021_SOURCE.attribution);
    expect(raw.features[0].geometry.coordinates[0].length).toBeGreaterThan(100);
  });

  it("independently associates all three study windows without modifying source access evidence", () => {
    const osm = JSON.parse(
      readFileSync(path.join(directory, "osm-snapshot.json"), "utf8"),
    ) as CommunitySnapshot;
    const before = JSON.stringify(osm);
    const counts: Record<string, Record<string, number>> = {};
    for (const [areaId, area] of Object.entries(osm.areas)) {
      counts[areaId] = {};
      for (const entry of area.features) {
        const result = atlasGeographyForPoint(
          entry.geometry.coordinates,
          snapshot,
        );
        expect(result.status).toBe("matched");
        expect(result.geographyVintage).toBe(2021);
        expect(result.matches).toHaveLength(1);
        const code = result.matches[0].code;
        counts[areaId][code] = (counts[areaId][code] ?? 0) + 1;
        expect(entry.properties.routeEndpoint).toBe(false);
        expect(entry.properties.gaisEvidenceState).toBe("COMMUNITY_REPORTED");
      }
    }
    expect(JSON.stringify(osm)).toBe(before);
    expect(counts.blacktown).toEqual({ "10750": 98 });
    expect(counts.penrith).toEqual({ "16350": 300 });
    expect(
      Object.values(counts.parramatta).reduce((sum, n) => sum + n, 0),
    ).toBe(165);
    expect(Object.keys(counts.parramatta).sort()).toEqual(["12380", "16260"]);
  });
});
