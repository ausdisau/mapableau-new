import nationalInventory from "./national-inventory.json";
import sydneySites from "./sydney-inventory.json";
import sydneySource from "./sydney-source.json";

export type ParkingSource = {
  key: string;
  label: string;
  publisher: string;
  portal: string;
  license?: string | null;
  retrievalMethod?: string;
  coverageKind?: string;
  centre?: string;
  retrievedAt?: string | null;
  layerDataLastEditAt?: string | null;
  attribution?: string;
  sourceFeatureCount: number;
  mappedSpaces?: number | null;
  live?: false;
};

export type ParkingSite = {
  id: string;
  name: string;
  lat: number;
  lon: number;
  spaces: number | null;
  details: string;
  sourceId: string | null;
  suburb?: string | null;
  street?: string | null;
  address?: string | null;
  placement?: string | null;
  widthM?: number | null;
  lengthM?: number | null;
  sideOfStreet?: string | null;
  angle?: string | null;
  signage?: string | null;
  auditDate?: string | null;
  auditDateRaw?: string | null;
  evidenceUrl?: string | null;
  sourceKey: string;
  centre: string;
  jurisdiction: string;
};

export type CommunityParkingState = "reported_available" | "reported_full";

export type CommunityParkingReport = {
  state: CommunityParkingState;
  observedAt: string;
  expiresAt: string;
};

export type OperatorAvailability = {
  state: "available" | "full";
  count: number;
  observedAt: string;
  expiresAt: string;
  publisher: string;
  scope: "accessible_bays";
};

export type ParkingCatalogueSite = ParkingSite & {
  operatorAvailability: OperatorAvailability | null;
  communityReport: CommunityParkingReport | null;
};

export type ParkingCatalogue = {
  source: ParkingSource;
  sources: ParkingSource[];
  sites: ParkingCatalogueSite[];
  communityReportingEnabled: boolean;
  communityReportsReadable: boolean;
  total: number;
};

const sydney: ParkingSource = { ...sydneySource, key: "city-of-sydney", centre: "sydney", coverageKind: "mapped_locations", live: false };

export const parkingSources: ParkingSource[] = [
  sydney,
  ...nationalInventory.sources.map((source) => ({ ...source, live: false as const })),
];

const sites: ParkingSite[] = [
  ...sydneySites.map((site) => ({
    ...site,
    sourceKey: sydney.key,
    centre: "sydney",
    jurisdiction: "NSW",
  })),
  ...nationalInventory.sites,
];

const sitesById = new Map(sites.map((site) => [site.id, site]));

export const sourceCountsByCentre = sites.reduce<Record<string, number>>((counts, site) => {
  counts[site.centre] = (counts[site.centre] ?? 0) + 1;
  return counts;
}, Object.create(null));

export function findParkingSite(id: string): ParkingSite | undefined {
  return sitesById.get(id);
}

export function filterParkingSites({ centre, q }: { centre?: string; q?: string } = {}): ParkingSite[] {
  const words = q?.trim().toLocaleLowerCase("en-AU").split(/\s+/).filter(Boolean) ?? [];
  return sites.filter((site) => {
    if (centre && site.centre !== centre) return false;
    const label = [site.name, site.suburb, site.street, site.placement, site.centre, site.jurisdiction]
      .join(" ").toLocaleLowerCase("en-AU");
    return words.every((word) => label.includes(word));
  });
}
