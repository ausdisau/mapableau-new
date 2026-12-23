export type AtlasBoundaryMatch = {
  /** Exact ABS source code, interpreted only with its geography and vintage. */
  code: string;
  name: string;
  sourceObjectId: number;
  dataByRegionUrl: string;
};

/** Statistical point association, independent of current council jurisdiction. */
export type AtlasGeographyAssociation = {
  status: "matched" | "ambiguous" | "unmatched";
  method: "display_point_in_polygon";
  coordinate: [number, number];
  matches: AtlasBoundaryMatch[];
  geographyType: "LGA";
  geographyVintage: 2021;
  boundarySourceId: "abs-asgs3-lga2021";
  boundaryRetrievedAt: string;
};

export type AtlasBoundarySource = {
  id: "abs-asgs3-lga2021";
  name: string;
  url: string;
  publisher: string;
  retrievedAt: string;
  licence: "CC-BY-4.0";
  licenceUrl: string;
  attribution: string;
  sourceSpatialReference: 3857;
  outputSpatialReference: 4326;
  geographyType: "LGA";
  geographyVintage: 2021;
  geographyPurpose: "statistical";
  serviceItemId: string;
};
