import { describe, expect, it } from "vitest";

import { getAtlasContext } from "@/lib/access/community-infrastructure/atlas-context";
import { ABS_LGA_2021_SOURCE } from "@/lib/access/community-infrastructure/atlas-source";
import type { AtlasGeographyAssociation } from "@/lib/access/community-infrastructure/atlas-types";
import {
  getCommunityInfrastructure,
  parseCommunityQuery,
} from "@/lib/access/community-infrastructure/service";

const features = getCommunityInfrastructure(
  parseCommunityQuery(new URLSearchParams("area=parramatta")),
).features;

describe("independent ABS statistical context", () => {
  it("keeps complete-window context separate from filtered result counts", () => {
    const all = getCommunityInfrastructure(
      parseCommunityQuery(new URLSearchParams("area=parramatta")),
    );
    const filtered = getCommunityInfrastructure(
      parseCommunityQuery(
        new URLSearchParams(
          "area=parramatta&category=parking&council=cumberland_city&limit=1",
        ),
      ),
    );
    expect(filtered.features.length).toBeLessThan(all.features.length);
    expect(filtered.meta.atlasContext).toEqual(all.meta.atlasContext);
    expect(all.meta.atlasContext).toMatchObject({
      mode: "independent_statistical_boundary_match",
      countsScope: "whole_study_window_before_filters",
      demographicDataStatus: "not_imported",
      boundarySource: {
        id: "abs-asgs3-lga2021",
        geographyType: "LGA",
        geographyVintage: 2021,
        geographyPurpose: "statistical",
        licence: "CC-BY-4.0",
      },
    });
    const context = all.meta.atlasContext!;
    expect(
      context.statisticalAreas.reduce(
        (total, area) => total + area.featureCount,
        context.ambiguousFeatureCount +
          context.unmatchedFeatureCount +
          context.notJoinedFeatureCount,
      ),
    ).toBe(165);
  });

  it("does not infer a statistical area from council names or source codes", () => {
    const feature = structuredClone(features[0]);
    delete feature.properties.statisticalGeography;
    expect(feature.properties.councilJurisdiction).toBeDefined();
    expect(getAtlasContext([feature])).toMatchObject({
      statisticalAreas: [],
      notJoinedFeatureCount: 1,
      ambiguousFeatureCount: 0,
      unmatchedFeatureCount: 0,
    });
  });

  it.each(["vintage", "source", "retrieval", "coordinate", "multiple"])(
    "does not count an incompatible or stale association: %s",
    (reason) => {
      const feature = structuredClone(features[0]);
      const association = feature.properties.statisticalGeography!;
      expect(association.status).toBe("matched");
      if (reason === "vintage") {
        feature.properties.statisticalGeography = {
          ...association,
          geographyVintage: 2026,
        } as unknown as AtlasGeographyAssociation;
      } else if (reason === "source") {
        feature.properties.statisticalGeography = {
          ...association,
          boundarySourceId: "different-source",
        } as unknown as AtlasGeographyAssociation;
      } else if (reason === "retrieval") {
        association.boundaryRetrievedAt = "2021-01-01T00:00:00Z";
      } else if (reason === "coordinate") {
        association.coordinate[0] += 0.001;
      } else {
        association.matches.push({ ...association.matches[0] });
      }
      expect(getAtlasContext([feature])).toMatchObject({
        statisticalAreas: [],
        notJoinedFeatureCount: 1,
      });
    },
  );

  it("keeps ambiguous, unmatched and absent associations distinct", () => {
    const ambiguous = structuredClone(features[0]);
    ambiguous.properties.statisticalGeography!.status = "ambiguous";
    const unmatched = structuredClone(features[0]);
    unmatched.properties.statisticalGeography!.status = "unmatched";
    unmatched.properties.statisticalGeography!.matches = [];
    const absent = structuredClone(features[0]);
    delete absent.properties.statisticalGeography;
    expect(getAtlasContext([ambiguous, unmatched, absent])).toMatchObject({
      statisticalAreas: [],
      ambiguousFeatureCount: 1,
      unmatchedFeatureCount: 1,
      notJoinedFeatureCount: 1,
    });
  });

  it("preserves the independently attributed geography on every exported record", () => {
    for (const area of ["parramatta", "penrith", "blacktown"]) {
      const result = getCommunityInfrastructure(
        parseCommunityQuery(new URLSearchParams({ area, format: "geojson" })),
      );
      expect(result.meta.sources).toContainEqual({
        id: ABS_LGA_2021_SOURCE.id,
        url: ABS_LGA_2021_SOURCE.url,
        licence: "CC-BY-4.0",
        licenceUrl: ABS_LGA_2021_SOURCE.licenceUrl,
      });
      expect(result.meta.attribution).toContain(
        ABS_LGA_2021_SOURCE.attribution,
      );
      for (const feature of result.features) {
        expect(feature.properties.statisticalGeography).toMatchObject({
          geographyType: "LGA",
          geographyVintage: 2021,
          boundarySourceId: ABS_LGA_2021_SOURCE.id,
          boundaryRetrievedAt: ABS_LGA_2021_SOURCE.retrievedAt,
          coordinate: feature.geometry.coordinates,
        });
        expect(feature.properties.gaisEvidenceState).toBe("COMMUNITY_REPORTED");
        expect(feature.properties.routeEndpoint).toBe(false);
      }
    }
  });
});
