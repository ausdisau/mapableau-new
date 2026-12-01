import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { growthFlagsConfig } from "@/lib/growth/config/flags";
import { createMetricoolRestMarketingProvider } from "@/lib/growth/providers/metricool-rest-adapter";

describe("Growth Engine security", () => {
  it("does not enable live publish or ad spend by default", () => {
    expect(growthFlagsConfig.isLivePublishEnabled({})).toBe(false);
    expect(growthFlagsConfig.isAdSpendEnabled({})).toBe(false);
  });

  it("blocks schedule without approval hash", async () => {
    const provider = createMetricoolRestMarketingProvider({
      MAPABLE_GROWTH_ENABLED: "true",
      MAPABLE_GROWTH_LIVE_PUBLISH: "true",
      METRICOOL_API_TOKEN: "t",
      METRICOOL_USER_ID: "1",
    });
    const result = await provider.scheduleApprovedContent(
      {
        text: "x",
        mediaUrls: [],
        altTexts: [],
        brandExternalId: "1",
        networks: ["linkedin"],
        timezone: "Australia/Sydney",
      },
      { approvalHash: "" },
    );
    expect(result.ok).toBe(false);
  });

  it("never embeds Metricool secrets in client dashboard component", () => {
    const src = readFileSync(
      join(process.cwd(), "components/growth/GrowthDashboardClient.tsx"),
      "utf8",
    );
    expect(src).not.toMatch(/METRICOOL_API_TOKEN/);
    expect(src).not.toMatch(/X-Mc-Auth/);
  });

  it("preserves existing NDIS cron while adding growth crons", () => {
    const vercel = JSON.parse(
      readFileSync(join(process.cwd(), "vercel.json"), "utf8"),
    ) as { crons: Array<{ path: string }> };
    expect(
      vercel.crons.some((c) => c.path === "/api/admin/ingest/ndis-providers"),
    ).toBe(true);
    expect(
      vercel.crons.some((c) => c.path === "/api/admin/growth/ingest"),
    ).toBe(true);
    expect(
      vercel.crons.some((c) => c.path === "/api/admin/growth/weekly-brief"),
    ).toBe(true);
  });
});
