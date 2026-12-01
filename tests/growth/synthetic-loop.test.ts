import { describe, expect, it } from "vitest";

import { runSyntheticGrowthLoop } from "@/lib/growth/services/synthetic-loop";
import { createSyntheticMarketingProvider } from "@/lib/growth/providers/synthetic-adapter";
import { describeProviderResolution } from "@/lib/growth/providers/factory";
import { growthFlagsConfig } from "@/lib/growth/config/flags";

describe("Growth Engine synthetic loop", () => {
  it("completes evidence → hypothesis → draft → approval → dry-run schedule", async () => {
    const result = await runSyntheticGrowthLoop();
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.scheduleDryRun).toBe(true);
    expect(result.steps).toContain("privacy_ok");
    expect(result.steps).toContain("sensitive_rejected");
  });

  it("falls back to synthetic when REST credentials missing", () => {
    const desc = describeProviderResolution({
      MAPABLE_GROWTH_PROVIDER: "metricool_rest",
    });
    expect(desc.effective).toBe("synthetic");
    expect(desc.reason).toMatch(/credentials missing/i);
  });

  it("reports disconnected brand metrics as missing", async () => {
    const provider = createSyntheticMarketingProvider();
    const metrics = await provider.fetchAggregateMetrics({
      brandExternalId: "synthetic-adl",
      metricKeys: ["impressions"],
      window: {
        startUtc: "2026-11-30T00:00:00.000Z",
        endUtc: "2026-12-01T00:00:00.000Z",
      },
    });
    expect(metrics[0]?.provenance).toBe("missing");
  });

  it("keeps flags fail-closed by default", () => {
    expect(growthFlagsConfig.isEnabled({})).toBe(false);
    expect(growthFlagsConfig.isCronEnabled({})).toBe(false);
    expect(growthFlagsConfig.isLivePublishEnabled({})).toBe(false);
    expect(growthFlagsConfig.isAdSpendEnabled({})).toBe(false);
  });
});
