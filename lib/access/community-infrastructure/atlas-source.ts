import type { AtlasBoundarySource } from "./atlas-types";

// Reviewed metadata only. Full source polygons stay in the maintainer importer.
export const ABS_LGA_2021_SOURCE: AtlasBoundarySource = {
  id: "abs-asgs3-lga2021",
  name: "ABS ASGS Edition 3 — Local Government Areas 2021",
  url: "https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/LGA/MapServer/0",
  publisher: "Australian Bureau of Statistics",
  retrievedAt: "2026-11-29T03:17:01.705475+00:00",
  licence: "CC-BY-4.0",
  licenceUrl: "https://creativecommons.org/licenses/by/4.0/",
  attribution:
    "Australian Bureau of Statistics, Australian Statistical Geography Standard (ASGS) Edition 3, Local Government Areas 2021.",
  sourceSpatialReference: 3857,
  outputSpatialReference: 4326,
  geographyType: "LGA",
  geographyVintage: 2021,
  geographyPurpose: "statistical",
  serviceItemId: "6f2bc992ddaa484c9a2c845430642bba",
};
