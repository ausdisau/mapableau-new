import { describe, expect, it } from "vitest";

import { createMetricoolMcpMarketingProvider } from "@/lib/growth/providers/metricool-mcp-client";
import { createMetricoolRestMarketingProvider } from "@/lib/growth/providers/metricool-rest-adapter";

describe("Metricool adapters", () => {
  it("REST dry-runs schedule when live publish is off", async () => {
    const provider = createMetricoolRestMarketingProvider({
      METRICOOL_API_TOKEN: "token",
      METRICOOL_USER_ID: "1",
      MAPABLE_GROWTH_ENABLED: "true",
      MAPABLE_GROWTH_LIVE_PUBLISH: "false",
    });
    const result = await provider.scheduleApprovedContent(
      {
        text: "Test",
        mediaUrls: [],
        altTexts: [],
        brandExternalId: "123",
        networks: ["linkedin"],
        timezone: "Australia/Sydney",
      },
      { approvalHash: "abc", authorisedMutation: true },
    );
    expect(result.ok).toBe(true);
    expect(result.dryRun).toBe(true);
  });

  it("MCP refuses unattended publish", async () => {
    const provider = createMetricoolMcpMarketingProvider({});
    const result = await provider.scheduleApprovedContent(
      {
        text: "Test",
        mediaUrls: [],
        altTexts: [],
        brandExternalId: "123",
        networks: ["linkedin"],
        timezone: "Australia/Sydney",
      },
      { approvalHash: "abc" },
    );
    expect(result.ok).toBe(false);
    expect(result.dryRun).toBe(true);
    expect(result.message).toMatch(/unattended/i);
  });

  it("MCP marks inbox comments unsupported", async () => {
    const provider = createMetricoolMcpMarketingProvider({});
    const caps = await provider.listMetricCapabilities("x");
    expect(
      caps.find((c) => c.metricKey === "inbox_comments")?.supported,
    ).toBe(false);
  });
});
