import type { OperatorAvailability, ParkingSite } from "./inventory";

type VerifiedProvider = {
  publisher: string;
  maxAgeMs: number;
  // Internal site ID -> exact operator facility or designated-bay ID.
  siteIds: Readonly<Record<string, string>>;
  // Normalised payload. The approved adapter must extract actual observation time.
  read: () => Promise<unknown>;
};

const MAX_OPERATOR_AGE_MS = 5 * 60 * 1000;
const UTC_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

// Add only adapters with independent evidence of a designated accessible scope,
// permission to reuse, an exact provider ID crosswalk, and a tested freshness policy.
const VERIFIED_PROVIDERS: readonly VerifiedProvider[] = [];

export function validateOperatorAvailability(
  record: unknown,
  externalId: string,
  publisher: string,
  maxAgeMs: number,
  now = Date.now(),
): OperatorAvailability | null {
  if (!record || typeof record !== "object") return null;
  const data = record as Record<string, unknown>;
  if (
    data.externalId !== externalId ||
    data.scope !== "accessible_bays" ||
    data.restrictionActive !== true ||
    typeof data.observedAt !== "string" ||
    !UTC_TIMESTAMP.test(data.observedAt) ||
    typeof data.availableCount !== "number" ||
    !Number.isSafeInteger(data.availableCount) ||
    typeof data.monitoredCount !== "number" ||
    !Number.isSafeInteger(data.monitoredCount) ||
    data.monitoredCount < 1 ||
    data.availableCount < 0 ||
    data.availableCount > data.monitoredCount ||
    !Number.isFinite(maxAgeMs) ||
    maxAgeMs <= 0
  ) return null;

  const observed = Date.parse(data.observedAt);
  const expires = observed + Math.min(maxAgeMs, MAX_OPERATOR_AGE_MS);
  if (
    !Number.isFinite(observed) ||
    observed > now ||
    now >= expires ||
    new Date(observed).toISOString().slice(0, 19) !== data.observedAt.slice(0, 19)
  ) return null;

  return {
    state: data.availableCount > 0 ? "available" : "full",
    count: data.availableCount,
    observedAt: new Date(observed).toISOString(),
    expiresAt: new Date(expires).toISOString(),
    publisher,
    scope: "accessible_bays",
  };
}

export async function listOperatorAvailability(
  sites: readonly ParkingSite[],
  providers: readonly VerifiedProvider[] = VERIFIED_PROVIDERS,
): Promise<Map<string, OperatorAvailability>> {
  const reports = new Map<string, OperatorAvailability>();
  const sharedSites = new Set<string>();
  for (const provider of providers) {
    const mappedSites = sites.filter((site) => Object.hasOwn(provider.siteIds, site.id));
    if (!mappedSites.length) continue;
    let payload: unknown;
    try {
      payload = await provider.read();
    } catch {
      continue;
    }
    if (!Array.isArray(payload)) continue;
    const now = Date.now();
    for (const { id } of mappedSites) {
      const matches = payload.filter((item) => item?.externalId === provider.siteIds[id]);
      if (matches.length !== 1) continue;
      const availability = validateOperatorAvailability(
        matches[0], provider.siteIds[id], provider.publisher, provider.maxAgeMs, now,
      );
      if (!availability) continue;
      // Competing valid scopes are withheld until resolved by the source registry.
      if (reports.has(id)) sharedSites.add(id);
      else reports.set(id, availability);
    }
  }
  for (const id of sharedSites) reports.delete(id);
  return reports;
}
