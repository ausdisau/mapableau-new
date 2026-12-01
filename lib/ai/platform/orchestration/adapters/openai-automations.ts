import { agentRuntimeFlagsConfig } from "@/lib/ai/platform/orchestration/config/flags";

/**
 * Optional OpenAI Agents API scheduled automations adapter.
 * Official API: client.beta.agents.automations.create (periodic/once).
 *
 * v0.1: disabled by default. Local runtime remains governance SoT.
 * Never expose unrestricted schedule-creation credentials to LLMs.
 * Agents may only create local schedule *requests*; humans approve them.
 */
export type OpenAiAutomationCreateInput = {
  type: "periodic" | "once";
  name: string;
  expression?: string;
  timezone?: string;
  runAtUnix?: number;
  agentId?: string;
};

export type OpenAiAutomationAdapterResult =
  | { ok: true; dryRun: true; message: string }
  | { ok: false; message: string };

export function createOpenAiAutomationDryRun(
  input: OpenAiAutomationCreateInput,
): OpenAiAutomationAdapterResult {
  if (!agentRuntimeFlagsConfig.isOpenAiAutomationsEnabled()) {
    return {
      ok: false,
      message:
        "MAPABLE_AGENT_RUNTIME_OPENAI_AUTOMATIONS is disabled. Local schedule requests only.",
    };
  }

  // Even when the flag is on, v0.1 never performs a live API write from this path.
  return {
    ok: true,
    dryRun: true,
    message: `Dry-run OpenAI automation (${input.type}:${input.name}) — no credentials sent to models; no live schedule created.`,
  };
}

export function openaiAutomationsToolPolicy(): {
  exposeAutomationsToolToLlm: false;
  reason: string;
} {
  return {
    exposeAutomationsToolToLlm: false,
    reason:
      "Do not expose unrestricted schedule-creation credentials or the automations write tool to language models.",
  };
}
