import { ABS_LGA_2021_SOURCE } from "./atlas-source";
import type { AtlasBoundaryMatch, AtlasBoundarySource } from "./atlas-types";
import type { CommunityInfrastructureFeature } from "./types";

export type AtlasContext = {
  mode: "independent_statistical_boundary_match";
  boundarySource: AtlasBoundarySource;
  countsScope: "whole_study_window_before_filters";
  statisticalAreas: Array<AtlasBoundaryMatch & { featureCount: number }>;
  ambiguousFeatureCount: number;
  unmatchedFeatureCount: number;
  notJoinedFeatureCount: number;
  demographicDataStatus: "not_imported";
  notice: string;
};

/** Area context is counted independently of current NSW council jurisdiction. */
export function getAtlasContext(
  features: CommunityInfrastructureFeature[],
): AtlasContext {
  const areas = new Map<
    string,
    AtlasBoundaryMatch & { featureCount: number }
  >();
  let ambiguousFeatureCount = 0;
  let unmatchedFeatureCount = 0;
  let notJoinedFeatureCount = 0;
  for (const feature of features) {
    const association = feature.properties.statisticalGeography;
    if (
      !association ||
      association.boundarySourceId !== ABS_LGA_2021_SOURCE.id ||
      association.geographyType !== "LGA" ||
      association.geographyVintage !== 2021 ||
      association.boundaryRetrievedAt !== ABS_LGA_2021_SOURCE.retrievedAt ||
      association.coordinate[0] !== feature.geometry.coordinates[0] ||
      association.coordinate[1] !== feature.geometry.coordinates[1]
    ) {
      notJoinedFeatureCount += 1;
    } else if (association.status === "ambiguous") {
      ambiguousFeatureCount += 1;
    } else if (association.status === "unmatched") {
      unmatchedFeatureCount += 1;
    } else if (association.matches.length !== 1) {
      notJoinedFeatureCount += 1;
    } else {
      const match = association.matches[0];
      const prior = areas.get(match.code);
      areas.set(match.code, {
        ...match,
        featureCount: (prior?.featureCount ?? 0) + 1,
      });
    }
  }
  return {
    mode: "independent_statistical_boundary_match",
    boundarySource: ABS_LGA_2021_SOURCE,
    countsScope: "whole_study_window_before_filters",
    statisticalAreas: [...areas.values()].sort((a, b) =>
      a.name.localeCompare(b.name),
    ),
    ambiguousFeatureCount,
    unmatchedFeatureCount,
    notJoinedFeatureCount,
    demographicDataStatus: "not_imported",
    notice:
      "Marker locations were matched independently to ABS LGA 2021 statistical polygons. These areas can differ from current NSW council boundaries. Counts cover the whole study window before filters, not complete LGA inventories. Regional statistics open on the ABS website; demographic values have not been imported into MapAble.",
  };
}
