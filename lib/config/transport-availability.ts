/**
 * Parking and transport availability (participants and providers).
 *
 * Every flag defaults to false (`=== "true"` to enable), per
 * docs/remediation/FEATURE_FREEZE.md. The tool composes data MapAble already
 * holds (vehicle availability windows, venue observations, trip requests,
 * the NDIS catalogue and Provider Finder list) with the TfNSW Car Park API
 * through the existing TfNSW client. It books nothing and assigns nobody.
 */
import { isTfnswConfigured } from "@/lib/config/tfnsw";

const DEFAULT_DEMAND_K = 5;
const DEFAULT_DEMAND_WINDOW_DAYS = 28;

export const transportAvailabilityConfig = {
  /** Master switch for the participant and provider pages and APIs. */
  get enabled() {
    return process.env.MAPABLE_TRANSPORT_AVAILABILITY_ENABLED === "true";
  },
  /** Live TfNSW Car Park API reads (needs TFNSW_API_KEY as well). */
  get carParksEnabled() {
    return process.env.TFNSW_CARPARK_ENABLED === "true";
  },
  /** Smallest count shown in provider demand; smaller cells are suppressed. */
  get demandK() {
    const raw = Number(
      process.env.MAPABLE_TRANSPORT_DEMAND_K ?? DEFAULT_DEMAND_K,
    );
    // Never allow a threshold below the default: it protects participants.
    return Number.isInteger(raw) && raw >= DEFAULT_DEMAND_K
      ? raw
      : DEFAULT_DEMAND_K;
  },
  get demandWindowDays() {
    return DEFAULT_DEMAND_WINDOW_DAYS;
  },
};

export function isTransportAvailabilityEnabled(): boolean {
  return transportAvailabilityConfig.enabled;
}

export function isTfnswCarParkAvailable(): boolean {
  return transportAvailabilityConfig.carParksEnabled && isTfnswConfigured();
}
