/**
 * Western Sydney suburb adjacency for cross-district discovery demos.
 * Slugs are normalised lowercase with underscores.
 * This is a presentation/matching aid — not an LGA or funding boundary.
 */

export type SuburbNode = {
  slug: string;
  label: string;
  district: string;
  neighbours: string[];
};

export const WESTERN_SYDNEY_SUBURBS: Record<string, SuburbNode> = {
  mount_druitt: {
    slug: "mount_druitt",
    label: "Mount Druitt",
    district: "blacktown",
    neighbours: ["st_marys", "rooty_hill", "minchinbury", "emerton"],
  },
  st_marys: {
    slug: "st_marys",
    label: "St Marys",
    district: "penrith",
    neighbours: ["mount_druitt", "oxley_park", "colyton", "werrington"],
  },
  rooty_hill: {
    slug: "rooty_hill",
    label: "Rooty Hill",
    district: "blacktown",
    neighbours: ["mount_druitt", "doonside"],
  },
  minchinbury: {
    slug: "minchinbury",
    label: "Minchinbury",
    district: "blacktown",
    neighbours: ["mount_druitt", "st_marys"],
  },
  emerton: {
    slug: "emerton",
    label: "Emerton",
    district: "blacktown",
    neighbours: ["mount_druitt"],
  },
  oxley_park: {
    slug: "oxley_park",
    label: "Oxley Park",
    district: "penrith",
    neighbours: ["st_marys"],
  },
  colyton: {
    slug: "colyton",
    label: "Colyton",
    district: "penrith",
    neighbours: ["st_marys", "mount_druitt"],
  },
  werrington: {
    slug: "werrington",
    label: "Werrington",
    district: "penrith",
    neighbours: ["st_marys"],
  },
  doonside: {
    slug: "doonside",
    label: "Doonside",
    district: "blacktown",
    neighbours: ["rooty_hill"],
  },
};

export function normaliseSuburbSlug(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

/** Areas a search at `suburb` may include when cross-district is allowed. */
export function expandSearchAreas(
  suburb: string,
  options: { crossDistrict?: boolean } = {},
): string[] {
  const slug = normaliseSuburbSlug(suburb);
  const node = WESTERN_SYDNEY_SUBURBS[slug];
  if (!node) return [slug];
  if (!options.crossDistrict) return [slug];
  return Array.from(new Set([slug, ...node.neighbours]));
}

export function openingServesSuburb(
  servesAreas: string[],
  serviceAreaCode: string,
  suburb: string,
  options: { crossDistrict?: boolean } = {},
): boolean {
  const targets = expandSearchAreas(suburb, options);
  const served = new Set(
    [serviceAreaCode, ...servesAreas].map(normaliseSuburbSlug),
  );
  return targets.some((t) => served.has(t));
}
