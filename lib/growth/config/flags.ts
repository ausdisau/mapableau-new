/**
 * MapAble Growth Engine feature flags — fail-closed (default false).
 * Live Metricool publishing and cron remain off until accountable approval.
 */

export type GrowthFlagEnv =
  | NodeJS.ProcessEnv
  | Record<string, string | undefined>;

export type GrowthProviderMode =
  | "synthetic"
  | "metricool_rest"
  | "metricool_mcp";

function envFlag(name: string, env: GrowthFlagEnv): boolean {
  return env[name] === "true";
}

function parseProvider(raw: string | undefined): GrowthProviderMode {
  if (raw === "metricool_rest" || raw === "metricool_mcp") return raw;
  return "synthetic";
}

export const growthFlagsConfig = {
  isEnabled(env: GrowthFlagEnv = process.env): boolean {
    if (envFlag("MAPABLE_GROWTH_EMERGENCY_PAUSE", env)) return false;
    return envFlag("MAPABLE_GROWTH_ENABLED", env);
  },

  isEmergencyPaused(env: GrowthFlagEnv = process.env): boolean {
    return envFlag("MAPABLE_GROWTH_EMERGENCY_PAUSE", env);
  },

  getProviderMode(env: GrowthFlagEnv = process.env): GrowthProviderMode {
    return parseProvider(env.MAPABLE_GROWTH_PROVIDER?.trim());
  },

  isCronEnabled(env: GrowthFlagEnv = process.env): boolean {
    return this.isEnabled(env) && envFlag("MAPABLE_GROWTH_CRON_ENABLED", env);
  },

  isLivePublishEnabled(env: GrowthFlagEnv = process.env): boolean {
    return (
      this.isEnabled(env) && envFlag("MAPABLE_GROWTH_LIVE_PUBLISH", env)
    );
  },

  isAdSpendEnabled(env: GrowthFlagEnv = process.env): boolean {
    return (
      this.isEnabled(env) && envFlag("MAPABLE_GROWTH_AD_SPEND_ENABLED", env)
    );
  },

  getMetricoolApiToken(env: GrowthFlagEnv = process.env): string | undefined {
    const v = env.METRICOOL_API_TOKEN?.trim();
    return v && v.length > 0 ? v : undefined;
  },

  getMetricoolUserId(env: GrowthFlagEnv = process.env): string | undefined {
    const v = env.METRICOOL_USER_ID?.trim();
    return v && v.length > 0 ? v : undefined;
  },

  getMetricoolUserToken(env: GrowthFlagEnv = process.env): string | undefined {
    const v = env.METRICOOL_USER_TOKEN?.trim();
    return v && v.length > 0 ? v : undefined;
  },

  /** Comma-separated Metricool blogIds allowed for growth operations. */
  getBrandAllowlist(env: GrowthFlagEnv = process.env): string[] {
    const raw = env.MAPABLE_GROWTH_BRAND_ALLOWLIST?.trim();
    if (!raw) return [];
    return raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  },

  hasRestCredentials(env: GrowthFlagEnv = process.env): boolean {
    return Boolean(this.getMetricoolApiToken(env) && this.getMetricoolUserId(env));
  },

  hasMcpCredentials(env: GrowthFlagEnv = process.env): boolean {
    return Boolean(
      this.getMetricoolUserToken(env) && this.getMetricoolUserId(env),
    );
  },
};
