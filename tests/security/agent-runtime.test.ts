import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { agentRuntimeFlagsConfig } from "@/lib/agent-runtime/config/flags";
import { authoriseAgentAction } from "@/lib/agent-runtime/governance";
import { openaiAutomationsToolPolicy } from "@/lib/agent-runtime/adapters/openai-automations";

describe("Agent Runtime security", () => {
  it("defaults all execution flags off", () => {
    expect(agentRuntimeFlagsConfig.isEnabled({})).toBe(false);
    expect(agentRuntimeFlagsConfig.isCronEnabled({})).toBe(false);
    expect(agentRuntimeFlagsConfig.isLiveExecutionEnabled({})).toBe(false);
    expect(agentRuntimeFlagsConfig.isOpenAiAutomationsEnabled({})).toBe(false);
  });

  it("requires approval for public publish and deploy", () => {
    expect(
      authoriseAgentAction({
        actor: "agent",
        action: "public_content_publish",
      }).allowed,
    ).toBe(false);
    expect(
      authoriseAgentAction({
        actor: "agent",
        action: "production_code_deploy",
      }).allowed,
    ).toBe(false);
  });

  it("never exposes automations tool to LLMs", () => {
    expect(openaiAutomationsToolPolicy().exposeAutomationsToolToLlm).toBe(
      false,
    );
  });

  it("does not embed schedule secrets in the admin client", () => {
    const src = readFileSync(
      join(process.cwd(), "components/agent-runtime/AgentsDashboardClient.tsx"),
      "utf8",
    );
    expect(src).not.toMatch(/OPENAI_API_KEY/);
    expect(src).not.toMatch(/ADMIN_CRON_SECRET/);
    expect(src).not.toMatch(/automations\.create/);
  });

  it("preserves existing crons and adds heartbeat", () => {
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
      vercel.crons.some(
        (c) => c.path === "/api/admin/agent-runtime/heartbeat",
      ),
    ).toBe(true);
  });
});
