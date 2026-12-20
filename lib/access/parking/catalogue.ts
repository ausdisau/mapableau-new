import { communityReportsEnabled, listCommunityReports } from "./community-reports";
import { filterParkingSites, parkingSources, type ParkingCatalogue } from "./inventory";
import { listOperatorAvailability } from "./operator-availability";

export async function getParkingCatalogue(
  query: { centre?: string; q?: string; limit?: number; offset?: number } = {},
): Promise<ParkingCatalogue> {
  const matches = filterParkingSites(query);
  const offset = query.offset ?? 0;
  const sites = matches.slice(offset, query.limit == null ? undefined : offset + query.limit);
  const communityReportingEnabled = communityReportsEnabled();
  const [operatorAvailability, community] = await Promise.all([
    listOperatorAvailability(sites),
    communityReportingEnabled
      ? listCommunityReports(sites.map(({ id }) => id)).catch(() => null)
      : Promise.resolve(null),
  ]);
  return {
    source: parkingSources[0],
    sources: parkingSources,
    total: matches.length,
    communityReportingEnabled,
    communityReportsReadable: community !== null,
    sites: sites.map((site) => ({
      ...site,
      operatorAvailability: operatorAvailability.get(site.id) ?? null,
      communityReport: community?.get(site.id) ?? null,
    })),
  };
}
