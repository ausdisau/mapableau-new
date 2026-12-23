import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  applyAtlasAssociations,
  type AtlasAssociationsSidecar,
} from "@/lib/access/community-infrastructure/atlas-associations";
import {
  atlasGeographyForPoint,
  parseAtlasBoundarySnapshot,
} from "@/lib/access/community-infrastructure/atlas-geometry";
import { ABS_LGA_2021_SOURCE } from "@/lib/access/community-infrastructure/atlas-source";
import type { AtlasGeographyAssociation } from "@/lib/access/community-infrastructure/atlas-types";
import type { CommunitySnapshot } from "@/lib/access/community-infrastructure/types";

const directory = path.resolve("data/community-infrastructure");
const originalBytes = readFileSync(path.join(directory, "osm-snapshot.json"));
const original = JSON.parse(
  originalBytes.toString("utf8"),
) as CommunitySnapshot;
const shipped = JSON.parse(
  readFileSync(path.join(directory, "atlas-associations.json"), "utf8"),
) as AtlasAssociationsSidecar;

function fixture() {
  const snapshot = structuredClone(original);
  const area = snapshot.areas.parramatta!;
  area.features = area.features.slice(0, 2);
  snapshot.areas = { parramatta: area };
  const sidecar = structuredClone(shipped);
  const source = sidecar.areas.parramatta!;
  source.featureCount = area.features.length;
  source.associations = Object.fromEntries(
    area.features.map((feature) => [
      feature.id,
      source.associations[feature.id],
    ]),
  );
  sidecar.areas = { parramatta: source };
  return { snapshot, sidecar, ids: area.features.map((feature) => feature.id) };
}

function attachedCount(snapshot: CommunitySnapshot): number {
  return Object.values(snapshot.areas).reduce(
    (count, area) =>
      count +
      (area?.features.filter((feature) =>
        Object.prototype.hasOwnProperty.call(
          feature.properties,
          "statisticalGeography",
        ),
      ).length ?? 0),
    0,
  );
}

function deepFreeze(value: unknown): void {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
}

describe("atlas sidecar source identity guards", () => {
  it("attaches context to matching records without mutating either input", () => {
    const { snapshot, sidecar, ids } = fixture();
    const beforeSnapshot = JSON.stringify(snapshot);
    const beforeSidecar = JSON.stringify(sidecar);
    deepFreeze(snapshot);
    deepFreeze(sidecar);
    const output = applyAtlasAssociations(snapshot, sidecar);
    expect(output).not.toBe(snapshot);
    expect(output.areas).not.toBe(snapshot.areas);
    expect(attachedCount(output)).toBe(2);
    const association =
      output.areas.parramatta!.features[0].properties.statisticalGeography!;
    expect(association).toEqual(sidecar.areas.parramatta!.associations[ids[0]]);
    expect(association).not.toBe(
      sidecar.areas.parramatta!.associations[ids[0]],
    );
    association.coordinate[0] += 1;
    association.matches[0].name = "Changed output only";
    expect(JSON.stringify(snapshot)).toBe(beforeSnapshot);
    expect(JSON.stringify(sidecar)).toBe(beforeSidecar);
  });

  it("leaves a stale snapshot generation unjoined", () => {
    const { snapshot, sidecar } = fixture();
    snapshot.generatedAt = "2026-11-29T10:39:02.376Z";
    expect(attachedCount(applyAtlasAssociations(snapshot, sidecar))).toBe(0);
  });

  it("rejects malformed or incompatible top-level provenance", () => {
    const { snapshot, sidecar } = fixture();
    for (const change of [
      { schemaVersion: 2 },
      { sourceSnapshotGeneratedAt: null },
      { boundarySourceId: "another-source" },
      { geographyType: "SA2" },
      { geographyVintage: 2026 },
      { boundaryRetrievedAt: "2026-11-29T04:17:01.705475+00:00" },
      { areas: null },
    ]) {
      const changed = { ...sidecar, ...change };
      expect(attachedCount(applyAtlasAssociations(snapshot, changed))).toBe(0);
    }
    for (const invalid of [null, [], "sidecar", undefined])
      expect(attachedCount(applyAtlasAssociations(snapshot, invalid))).toBe(0);
  });

  it("requires every area anchor to match before attaching that area", () => {
    for (const change of [
      { retrievedAt: "2026-11-29T00:00:00Z" },
      { osmBaseTimestamp: "2026-11-29T00:00:00Z" },
      { inputElementCount: 999 },
      { featureCount: 999 },
      { featureCount: "2" },
    ]) {
      const { snapshot, sidecar } = fixture();
      Object.assign(sidecar.areas.parramatta!, change);
      expect(attachedCount(applyAtlasAssociations(snapshot, sidecar))).toBe(0);
    }
  });

  it("rejects missing, extra or replaced association keys for an entire area", () => {
    for (const mode of ["missing", "extra", "replaced"] as const) {
      const { snapshot, sidecar, ids } = fixture();
      const associations = sidecar.areas.parramatta!.associations;
      const saved = associations[ids[0]];
      if (mode !== "extra") delete associations[ids[0]];
      if (mode !== "missing") associations["osm:node:obsolete:toilet"] = saved;
      expect(attachedCount(applyAtlasAssociations(snapshot, sidecar))).toBe(0);
    }
  });

  it("rejects duplicate source IDs even when both declared counts match", () => {
    const { snapshot, sidecar } = fixture();
    snapshot.areas.parramatta!.features[1].id =
      snapshot.areas.parramatta!.features[0].id;
    expect(attachedCount(applyAtlasAssociations(snapshot, sidecar))).toBe(0);
  });

  it("leaves only the changed coordinate unjoined", () => {
    const { snapshot, sidecar } = fixture();
    snapshot.areas.parramatta!.features[0].geometry.coordinates[0] += 0.0001;
    const output = applyAtlasAssociations(snapshot, sidecar);
    expect(attachedCount(output)).toBe(1);
    expect(
      output.areas.parramatta!.features[0].properties.statisticalGeography,
    ).toBeUndefined();
  });

  it("requires each feature source retrieval time and area identity", () => {
    for (const field of ["source", "area", "id"] as const) {
      const { snapshot, sidecar } = fixture();
      const feature = snapshot.areas.parramatta!.features[0];
      if (field === "source")
        feature.properties.source.retrievedAt = "2026-11-29T00:00:00Z";
      if (field === "area") feature.properties.area = "penrith";
      if (field === "id") feature.properties.id = "another-feature";
      const output = applyAtlasAssociations(snapshot, sidecar);
      expect(attachedCount(output)).toBe(1);
      expect(
        output.areas.parramatta!.features[0].properties.statisticalGeography,
      ).toBeUndefined();
    }
  });

  it("rejects nested source, vintage, point, method and match-cardinality drift", () => {
    for (const change of [
      { boundarySourceId: "another-source" },
      { geographyType: "SA2" },
      { geographyVintage: 2026 },
      { boundaryRetrievedAt: "2026-11-29T04:17:01.705475+00:00" },
      { coordinate: [0, 0] },
      { method: "council_code_conversion" },
      { status: "verified" },
      { status: "matched", matches: [] },
    ]) {
      const { snapshot, sidecar, ids } = fixture();
      Object.assign(sidecar.areas.parramatta!.associations[ids[0]], change);
      expect(attachedCount(applyAtlasAssociations(snapshot, sidecar))).toBe(1);
    }
  });

  it("rejects malformed match identities and non-ABS navigation links", () => {
    for (const change of [
      { code: "6260" },
      { sourceObjectId: 0 },
      { name: "" },
      { dataByRegionUrl: "https://example.invalid/statistics" },
    ]) {
      const { snapshot, sidecar, ids } = fixture();
      Object.assign(
        sidecar.areas.parramatta!.associations[ids[0]].matches[0],
        change,
      );
      expect(attachedCount(applyAtlasAssociations(snapshot, sidecar))).toBe(1);
    }
  });

  it("preserves explicit ambiguous and unmatched outcomes", () => {
    const { snapshot, sidecar, ids } = fixture();
    sidecar.areas.parramatta!.associations[ids[0]].status = "ambiguous";
    sidecar.areas.parramatta!.associations[ids[1]].status = "unmatched";
    sidecar.areas.parramatta!.associations[ids[1]].matches = [];
    const output = applyAtlasAssociations(snapshot, sidecar);
    expect(
      output.areas.parramatta!.features.map(
        (feature) => feature.properties.statisticalGeography!.status,
      ),
    ).toEqual(["ambiguous", "unmatched"]);
  });

  it("preserves embedded associations even when incompatible with this sidecar", () => {
    const { snapshot, sidecar, ids } = fixture();
    const embedded = {
      ...structuredClone(sidecar.areas.parramatta!.associations[ids[0]]),
      geographyVintage: 2026,
      boundaryRetrievedAt: "2026-11-30T00:00:00Z",
    } as unknown as AtlasGeographyAssociation;
    snapshot.areas.parramatta!.features[0].properties.statisticalGeography =
      embedded;
    const output = applyAtlasAssociations(snapshot, sidecar);
    expect(
      output.areas.parramatta!.features[0].properties.statisticalGeography,
    ).toBe(embedded);
    expect(
      output.areas.parramatta!.features[1].properties.statisticalGeography,
    ).toEqual(sidecar.areas.parramatta!.associations[ids[1]]);
  });

  it("does not fall back when an embedded property is explicitly unavailable", () => {
    for (const embedded of [null, undefined]) {
      const { snapshot, sidecar } = fixture();
      Object.assign(snapshot.areas.parramatta!.features[0].properties, {
        statisticalGeography: embedded,
      });
      const output = applyAtlasAssociations(snapshot, sidecar);
      expect(
        output.areas.parramatta!.features[0].properties.statisticalGeography,
      ).toBe(embedded);
    }
  });
});

describe("shipped atlas sidecar", () => {
  const boundaryBytes = readFileSync(
    path.join(directory, "abs-lga-2021-boundaries.geojson"),
  );
  const boundaries = parseAtlasBoundarySnapshot(
    JSON.parse(boundaryBytes.toString("utf8")),
    JSON.parse(
      readFileSync(
        path.join(directory, "abs-lga-2021-boundaries-receipt.json"),
        "utf8",
      ),
    ),
    {
      byteLength: boundaryBytes.byteLength,
      sha256: createHash("sha256").update(boundaryBytes).digest("hex"),
    },
  );

  it("retains the exact pre-atlas OSM artifact and anchors all three areas", () => {
    const blobHash = createHash("sha1")
      .update(`blob ${originalBytes.byteLength}\0`)
      .update(originalBytes)
      .digest("hex");
    expect(blobHash).toBe("f87cd116268dd13a3bc78678521b90949bd3b0e1");
    expect(shipped.sourceSnapshotGeneratedAt).toBe(original.generatedAt);
    expect(shipped.boundarySourceId).toBe(ABS_LGA_2021_SOURCE.id);
    expect(shipped.boundaryRetrievedAt).toBe(ABS_LGA_2021_SOURCE.retrievedAt);
    expect(Object.keys(shipped.areas).sort()).toEqual(
      Object.keys(original.areas).sort(),
    );
    for (const [areaId, area] of Object.entries(original.areas)) {
      const source = shipped.areas[areaId as keyof typeof shipped.areas]!;
      expect(source).toMatchObject({
        retrievedAt: area!.retrievedAt,
        osmBaseTimestamp: area!.osmBaseTimestamp,
        inputElementCount: area!.inputElementCount,
        featureCount: area!.features.length,
      });
      expect(Object.keys(source.associations).sort()).toEqual(
        area!.features.map((feature) => feature.id).sort(),
      );
    }
  });

  it("independently recomputes every association from the pinned ABS polygons", () => {
    const counts: Record<string, number> = {};
    let featureCount = 0;
    for (const [areaId, area] of Object.entries(original.areas)) {
      const source = shipped.areas[areaId as keyof typeof shipped.areas]!;
      for (const feature of area!.features) {
        const expected = atlasGeographyForPoint(
          feature.geometry.coordinates,
          boundaries,
        );
        expect(source.associations[feature.id]).toEqual(expected);
        expect(expected.status).toBe("matched");
        const key = `${areaId}:${expected.matches[0].code}`;
        counts[key] = (counts[key] ?? 0) + 1;
        featureCount += 1;
      }
    }
    expect(featureCount).toBe(563);
    expect(counts).toEqual({
      "parramatta:16260": 157,
      "parramatta:12380": 8,
      "penrith:16350": 300,
      "blacktown:10750": 98,
    });
  });

  it("adds only statistical context and preserves every original facility field", () => {
    const beforeOriginal = JSON.stringify(original);
    const beforeSidecar = JSON.stringify(shipped);
    const output = applyAtlasAssociations(original, shipped);
    expect(attachedCount(output)).toBe(563);
    const withoutContext = structuredClone(output);
    for (const area of Object.values(withoutContext.areas))
      for (const feature of area!.features)
        delete feature.properties.statisticalGeography;
    expect(withoutContext).toEqual(original);
    expect(JSON.stringify(original)).toBe(beforeOriginal);
    expect(JSON.stringify(shipped)).toBe(beforeSidecar);
  });
});
