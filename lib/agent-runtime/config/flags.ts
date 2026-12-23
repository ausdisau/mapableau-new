/**
 * AD Agent Runtime flags — fail-closed (default false).
 * Live execution and OpenAI automations stay off until accountable approval.
 */

export type AgentRuntimeFlagEnv =
  | NodeJS.ProcessEnv
  | Record<string, string | undefined>;

function envFlag(name: string, env: AgentRuntimeFlagEnv): boolean {
  return env[name] === "true";
}

function envInt(
  name: string,
  fallback: number,
  env: AgentRuntimeFlagEnv,
): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export const agentRuntimeFlagsConfig = {
  isEnabled(env: AgentRuntimeFlagEnv = process.env): boolean {
    if (envFlag("MAPABLE_AGENT_RUNTIME_EMERGENCY_PAUSE", env)) return false;
    return envFlag("MAPABLE_AGENT_RUNTIME_ENABLED", env);
  },

  isEmergencyPaused(env: AgentRuntimeFlagEnv = process.env): boolean {
    return envFlag("MAPABLE_AGENT_RUNTIME_EMERGENCY_PAUSE", env);
  },

  isCronEnabled(env: AgentRuntimeFlagEnv = process.env): boolean {
    return (
      this.isEnabled(env) &&
      envFlag("MAPABLE_AGENT_RUNTIME_CRON_ENABLED", env)
    );
  },

  isLiveExecutionEnabled(env: AgentRuntimeFlagEnv = process.env): boolean {
    return (
      this.isEnabled(env) &&
      envFlag("MAPABLE_AGENT_RUNTIME_LIVE_EXECUTION", env)
    );
  },

  isOpenAiAutomationsEnabled(
    env: AgentRuntimeFlagEnv = process.env,
  ): boolean {
    return (
      this.isEnabled(env) &&
      envFlag("MAPABLE_AGENT_RUNTIME_OPENAI_AUTOMATIONS", env)
    );
  },

  getMaxDelegationDepth(env: AgentRuntimeFlagEnv = process.env): number {
    return envInt("MAPABLE_AGENT_RUNTIME_MAX_DELEGATION_DEPTH", 2, env);
  },

  getMaxRuntimeMs(env: AgentRuntimeFlagEnv = process.env): number {
    return envInt("MAPABLE_AGENT_RUNTIME_MAX_RUNTIME_MS", 60_000, env);
  },

  getMaxActivationsPerDay(env: AgentRuntimeFlagEnv = process.env): number {
    return envInt("MAPABLE_AGENT_RUNTIME_MAX_ACTIVATIONS_PER_DAY", 24, env);
  },

  getGlobalBudgetTokens(env: AgentRuntimeFlagEnv = process.env): number {
    return envInt("MAPABLE_AGENT_RUNTIME_GLOBAL_BUDGET_TOKENS", 100_000, env);
  },

  getPerAgentBudgetTokens(env: AgentRuntimeFlagEnv = process.env): number {
    return envInt("MAPABLE_AGENT_RUNTIME_PER_AGENT_BUDGET_TOKENS", 20_000, env);
  },

  getLeaseTtlMs(env: AgentRuntimeFlagEnv = process.env): number {
    return envInt("MAPABLE_AGENT_RUNTIME_LEASE_TTL_MS", 30_000, env);
  },
};
