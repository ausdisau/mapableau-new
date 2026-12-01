import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { adOneOrchestrationFlags } from "@/lib/ai/platform/orchestration/config/flags";
import { getAiCapability } from "@/lib/ai/platform/capabilities/registry";

describe("AD One security posture", () => {
  it("fail-closes orchestration flags by default", () => {
    const env = {};
    expect(adOneOrchestrationFlags.isEnabled(env)).toBe(false);
    expect(adOneOrchestrationFlags.isLiveExecutionEnabled(env)).toBe(false);
    expect(adOneOrchestrationFlags.isCronEnabled(env)).toBe(false);
    expect(adOneOrchestrationFlags.isOpenAiAutomationsEnabled(env)).toBe(false);
  });

  it("growth capabilities prohibit participant data and publish", () => {
    const analytics = getAiCapability("growth.analytics.cycle");
    const content = getAiCapability("growth.content.draft");
    expect(analytics?.prohibitedUses).toEqual(
      expect.arrayContaining([
        "participant_data_access",
        "live_publish",
        "care_decisions",
      ]),
    );
    expect(content?.prohibitedDataClasses).toEqual(
      expect.arrayContaining(["participant_pii", "safeguarding"]),
    );
    expect(content?.prohibitedUses).toContain("public_content_publish");
  });

  it("does not embed Metricool or schedule secrets in admin client UI", () => {
    const client = readFileSync(
      join(
        process.cwd(),
        "components/agent-runtime/AgentsDashboardClient.tsx",
      ),
      "utf8",
    );
    const panel = readFileSync(
      join(process.cwd(), "components/ai-platform/AdOneOrchestrationPanel.tsx"),
      "utf8",
    );
    for (const source of [client, panel]) {
      expect(source).not.toMatch(/METRICOOL_/);
      expect(source).not.toMatch(/ADMIN_CRON_SECRET/);
      expect(source).not.toMatch(/sk-/);
    }
  });

  it("development preflight capability forbids auto-merge credentials", () => {
    const cap = getAiCapability("development.cursor.preflight");
    expect(cap?.prohibitedUses).toEqual(
      expect.arrayContaining([
        "automatic_production_merge",
        "hold_production_merge_credentials",
      ]),
    );
  });
});
