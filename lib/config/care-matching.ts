import { getMapAbleIntelligenceConfig } from "@/intelligence/config";

function envBoolean(name: string): boolean {
  const value = process.env[name];
  return value === "true" || value === "1" || value === "yes";
}

export type CareMatchingConfig = {
  enabled: boolean;
  /** Live worker records. Off by default: the first slice runs on synthetic data only. */
  liveData: boolean;
  auditEnabled: boolean;
};

/**
 * Fail-closed. Needs MAPABLE_AI_ENABLED, MAPABLE_AI_CARE_ENABLED and
 * MAPABLE_CARE_MATCHING_ENABLED. Live data needs MAPABLE_CARE_MATCHING_LIVE_DATA too.
 */
export function getCareMatchingConfig(): CareMatchingConfig {
  const intelligence = getMapAbleIntelligenceConfig();
  const enabled =
    intelligence.enabled && intelligence.modules.care && envBoolean("MAPABLE_CARE_MATCHING_ENABLED");
  return {
    enabled,
    liveData: enabled && envBoolean("MAPABLE_CARE_MATCHING_LIVE_DATA"),
    auditEnabled: intelligence.auditEnabled,
  };
}
