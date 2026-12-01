import { growthFlagsConfig, type GrowthFlagEnv } from "@/lib/growth/config/flags";
import { createMetricoolMcpMarketingProvider } from "@/lib/growth/providers/metricool-mcp-client";
import { createMetricoolRestMarketingProvider } from "@/lib/growth/providers/metricool-rest-adapter";
import { createSyntheticMarketingProvider } from "@/lib/growth/providers/synthetic-adapter";
import type { MarketingProvider } from "@/lib/growth/providers/types";

/**
 * Resolve marketing provider from flags.
 * Never silently upgrades synthetic → live when credentials are missing.
 */
export function resolveMarketingProvider(
  env: GrowthFlagEnv = process.env,
): MarketingProvider {
  const mode = growthFlagsConfig.getProviderMode(env);

  if (mode === "metricool_rest") {
    if (!growthFlagsConfig.hasRestCredentials(env)) {
      return createSyntheticMarketingProvider();
    }
    return createMetricoolRestMarketingProvider(env);
  }

  if (mode === "metricool_mcp") {
    // MCP remains a distinct assisted path; factory returns the MCP client
    // which itself refuses unattended writes.
    return createMetricoolMcpMarketingProvider(env);
  }

  return createSyntheticMarketingProvider();
}

export function describeProviderResolution(env: GrowthFlagEnv = process.env): {
  requested: string;
  effective: MarketingProvider["providerId"];
  reason: string;
} {
  const requested = growthFlagsConfig.getProviderMode(env);
  const provider = resolveMarketingProvider(env);
  let reason = "Using configured provider";
  if (
    requested === "metricool_rest" &&
    provider.providerId === "synthetic"
  ) {
    reason =
      "REST requested but credentials missing — fell back to synthetic (no silent live upgrade)";
  }
  return {
    requested,
    effective: provider.providerId,
    reason,
  };
}
