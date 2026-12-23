import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import {
  applyAtlasAssociations,
  type AtlasAssociationsSidecar,
} from "@/lib/access/community-infrastructure/atlas-associations";
import { getAtlasContext } from "@/lib/access/community-infrastructure/atlas-context";
import type { CommunitySnapshot } from "@/lib/access/community-infrastructure/types";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const require = createRequire(import.meta.url);
const temporaryRoots: string[] = [];
const receiptTime = "2026-11-29T04:00:00.000Z";

function fixture() {
  const cwd = mkdtempSync(path.join(tmpdir(), "mapable-community-refresh-"));
  temporaryRoots.push(cwd);
  const dataDirectory = path.join(cwd, "data/community-infrastructure");
  mkdirSync(dataDirectory, { recursive: true });
  for (const filename of [
    "osm-snapshot.json",
    "atlas-associations.json",
    "nsw-lga-boundaries.geojson",
    "nsw-lga-boundaries-receipt.json",
    "abs-lga-2021-boundaries.geojson",
    "abs-lga-2021-boundaries-receipt.json",
  ]) {
    copyFileSync(
      path.join(repositoryRoot, "data/community-infrastructure", filename),
      path.join(dataDirectory, filename),
    );
  }
  // The CLI reads data from this isolated cwd, while its imports use the real
  // repository tsconfig and pinned tsx loader. No repository data is rewritten.
  writeFileSync(
    path.join(cwd, "tsconfig.json"),
    JSON.stringify({
      extends: path.join(repositoryRoot, "tsconfig.json"),
      compilerOptions: { baseUrl: repositoryRoot },
    }),
  );
  const networkGuard = path.join(cwd, "network-disabled.mjs");
  writeFileSync(
    networkGuard,
    'globalThis.fetch = () => { throw new Error("Network is disabled in the CLI regression test"); };\n',
  );
  const snapshotPath = path.join(dataDirectory, "osm-snapshot.json");
  const sidecarPath = path.join(dataDirectory, "atlas-associations.json");
  const snapshotBytes = readFileSync(snapshotPath);
  const sidecarBytes = readFileSync(sidecarPath);
  const original = JSON.parse(snapshotBytes.toString()) as CommunitySnapshot;
  const sidecar = JSON.parse(
    sidecarBytes.toString(),
  ) as AtlasAssociationsSidecar;
  const [longitude, latitude] =
    original.areas.penrith!.features[0].geometry.coordinates;
  const sourcePath = path.join(cwd, "synthetic-penrith-source.json");
  writeFileSync(
    sourcePath,
    JSON.stringify({
      version: 0.6,
      osm3s: { timestamp_osm_base: "2026-11-28T00:00:00Z" },
      elements: [
        {
          type: "node",
          id: 900000001,
          lat: latitude,
          lon: longitude,
          timestamp: "2026-11-28T00:00:00Z",
          version: 1,
          tags: {
            amenity: "toilets",
            name: "Synthetic refreshed Penrith toilet",
          },
        },
      ],
    }),
  );
  return {
    cwd,
    networkGuard,
    snapshotPath,
    sidecarPath,
    snapshotBytes,
    sidecarBytes,
    original,
    sidecar,
    sourcePath,
  };
}

function runRefresh(input: ReturnType<typeof fixture>, args: string[]) {
  return spawnSync(
    process.execPath,
    [
      "--import",
      pathToFileURL(require.resolve("tsx")).href,
      "--import",
      pathToFileURL(input.networkGuard).href,
      path.join(repositoryRoot, "scripts/refresh-community-infrastructure.ts"),
      ...args,
    ],
    { cwd: input.cwd, encoding: "utf8", timeout: 30_000 },
  );
}

function refreshPenrith(input: ReturnType<typeof fixture>) {
  return runRefresh(input, [
    "--from-file",
    "penrith",
    input.sourcePath,
    "--retrieved-at",
    receiptTime,
  ]);
}

afterEach(() => {
  for (const directory of temporaryRoots.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("community infrastructure refresh CLI", () => {
  it("retains compatible context and original evidence in untouched areas during a single-area import", () => {
    const input = fixture();
    const result = refreshPenrith(input);
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr || result.stdout).toBe(0);
    const refreshed = JSON.parse(
      readFileSync(input.snapshotPath, "utf8"),
    ) as CommunitySnapshot;
    expect(refreshed.generatedAt).not.toBe(input.original.generatedAt);
    expect(refreshed.areas.penrith?.retrievedAt).toBe(receiptTime);
    expect(refreshed.areas.penrith?.features).toHaveLength(1);
    expect(refreshed.areas.penrith?.features[0].properties).toMatchObject({
      name: "Synthetic refreshed Penrith toilet",
      source: { retrievedAt: receiptTime },
      councilJurisdiction: { status: "matched" },
      statisticalGeography: { status: "matched" },
    });
    expect(readFileSync(input.sidecarPath)).toEqual(input.sidecarBytes);

    // The old global sidecar anchor no longer matches. Retained associations
    // must already be embedded; relaxing the runtime guard is not the fix.
    const served = applyAtlasAssociations(refreshed, input.sidecar);
    for (const areaId of ["parramatta", "blacktown"] as const) {
      const region = refreshed.areas[areaId]!;
      for (const feature of region.features) {
        expect(feature.properties.statisticalGeography).toEqual(
          input.sidecar.areas[areaId]!.associations[feature.id],
        );
      }
      const withoutDerivedContext = {
        ...region,
        features: region.features.map((feature) => {
          const properties = { ...feature.properties };
          delete properties.statisticalGeography;
          return { ...feature, properties };
        }),
      };
      expect(withoutDerivedContext).toEqual(input.original.areas[areaId]);
      const context = getAtlasContext(served.areas[areaId]!.features);
      expect(context.notJoinedFeatureCount).toBe(0);
      expect(
        context.statisticalAreas.reduce(
          (count, area) => count + area.featureCount,
          0,
        ),
      ).toBe(region.features.length);
    }
  }, 30_000);

  it("preserves both artifacts when the retained-area sidecar is unreadable", () => {
    const input = fixture();
    const invalidSidecar = "{invalid JSON\n";
    writeFileSync(input.sidecarPath, invalidSidecar);
    const result = refreshPenrith(input);
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stderr).not.toContain("Network is disabled");
    expect(readFileSync(input.snapshotPath)).toEqual(input.snapshotBytes);
    expect(readFileSync(input.sidecarPath, "utf8")).toBe(invalidSidecar);
  }, 30_000);

  it("rejects a different valid ABS retrieval date before changing either artifact or writing temporary output", () => {
    const input = fixture();
    const dataDirectory = path.dirname(input.sidecarPath);
    const receiptPath = path.join(
      dataDirectory,
      "abs-lga-2021-boundaries-receipt.json",
    );
    const receipt = JSON.parse(readFileSync(receiptPath, "utf8"));
    receipt.retrievedAt = "2026-11-28T03:17:01.705475+00:00";
    writeFileSync(receiptPath, JSON.stringify(receipt));
    const result = runRefresh(input, ["--atlas-sidecar"]);
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      "Atlas boundary retrieval metadata mismatch",
    );
    expect(result.stderr).not.toContain("Network is disabled");
    expect(readFileSync(input.snapshotPath)).toEqual(input.snapshotBytes);
    expect(readFileSync(input.sidecarPath)).toEqual(input.sidecarBytes);
    expect(
      readdirSync(dataDirectory).filter((filename) =>
        filename.endsWith(".tmp"),
      ),
    ).toEqual([]);
  }, 30_000);
});
