/**
 * AD One orchestration flags — fail-closed (default false).
 * Accepts MAPABLE_AD_ONE_* and legacy MAPABLE_AGENT_RUNTIME_* aliases.
 */

export type OrchestrationFlagEnv =
  | NodeJS.ProcessEnv
  | Record<string, string | undefined>;

function envFlag(name: string, env: OrchestrationFlagEnv): boolean {
  return env[name] === "true";
}

function anyFlag(names: string[], env: OrchestrationFlagEnv): boolean {
  return names.some((n) => envFlag(n, env));
}

function envInt(
  name: string,
  fallback: number,
  env: OrchestrationFlagEnv,
): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function firstInt(
  names: string[],
  fallback: number,
  env: OrchestrationFlagEnv,
): number {
  for (const name of names) {
    const raw = env[name]?.trim();
    if (!raw) continue;
    const n = Number.parseInt(raw, 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return fallback;
}

/** @deprecated Prefer adOneOrchestrationFlags — kept for shim callers. */
export type AgentRuntimeFlagEnv = OrchestrationFlagEnv;

export const adOneOrchestrationFlags = {
  isEmergencyPaused(env: OrchestrationFlagEnv = process.env): boolean {
    return anyFlag(
      [
        "MAPABLE_AD_ONE_ORCHESTRATION_EMERGENCY_PAUSE",
        "MAPABLE_AGENT_RUNTIME_EMERGENCY_PAUSE",
      ],
      env,
    );
  },

  isEnabled(env: OrchestrationFlagEnv = process.env): boolean {
    if (this.isEmergencyPaused(env)) return false;
    return anyFlag(
      [
        "MAPABLE_AD_ONE_ORCHESTRATION_ENABLED",
        "MAPABLE_AGENT_RUNTIME_ENABLED",
      ],
      env,
    );
  },

  isCronEnabled(env: OrchestrationFlagEnv = process.env): boolean {
    return (
      this.isEnabled(env) &&
      anyFlag(
        [
          "MAPABLE_AD_ONE_ORCHESTRATION_CRON_ENABLED",
          "MAPABLE_AGENT_RUNTIME_CRON_ENABLED",
        ],
        env,
      )
    );
  },

  isLiveExecutionEnabled(env: OrchestrationFlagEnv = process.env): boolean {
    return (
      this.isEnabled(env) &&
      anyFlag(
        [
          "MAPABLE_AD_ONE_ORCHESTRATION_LIVE_EXECUTION",
          "MAPABLE_AGENT_RUNTIME_LIVE_EXECUTION",
        ],
        env,
      )
    );
  },

  isOpenAiAutomationsEnabled(
    env: OrchestrationFlagEnv = process.env,
  ): boolean {
    return (
      this.isEnabled(env) &&
      anyFlag(
        [
          "MAPABLE_AD_ONE_OPENAI_AUTOMATIONS",
          "MAPABLE_AGENT_RUNTIME_OPENAI_AUTOMATIONS",
        ],
        env,
      )
    );
  },

  getMaxDelegationDepth(env: OrchestrationFlagEnv = process.env): number {
    return firstInt(
      [
        "MAPABLE_AD_ONE_MAX_DELEGATION_DEPTH",
        "MAPABLE_AGENT_RUNTIME_MAX_DELEGATION_DEPTH",
      ],
      2,
      env,
    );
  },

  getMaxRuntimeMs(env: OrchestrationFlagEnv = process.env): number {
    return firstInt(
      [
        "MAPABLE_AD_ONE_MAX_RUNTIME_MS",
        "MAPABLE_AGENT_RUNTIME_MAX_RUNTIME_MS",
      ],
      60_000,
      env,
    );
  },

  getMaxActivationsPerDay(env: OrchestrationFlagEnv = process.env): number {
    return firstInt(
      [
        "MAPABLE_AD_ONE_MAX_ACTIVATIONS_PER_DAY",
        "MAPABLE_AGENT_RUNTIME_MAX_ACTIVATIONS_PER_DAY",
      ],
      24,
      env,
    );
  },

  getGlobalBudgetTokens(env: OrchestrationFlagEnv = process.env): number {
    return firstInt(
      [
        "MAPABLE_AD_ONE_GLOBAL_BUDGET_TOKENS",
        "MAPABLE_AGENT_RUNTIME_GLOBAL_BUDGET_TOKENS",
      ],
      100_000,
      env,
    );
  },

  getPerAgentBudgetTokens(env: OrchestrationFlagEnv = process.env): number {
    return firstInt(
      [
        "MAPABLE_AD_ONE_PER_AGENT_BUDGET_TOKENS",
        "MAPABLE_AGENT_RUNTIME_PER_AGENT_BUDGET_TOKENS",
      ],
      20_000,
      env,
    );
  },

  getLeaseTtlMs(env: OrchestrationFlagEnv = process.env): number {
    return firstInt(
      ["MAPABLE_AD_ONE_LEASE_TTL_MS", "MAPABLE_AGENT_RUNTIME_LEASE_TTL_MS"],
      30_000,
      env,
    );
  },
};

/** Compat alias used by absorbed runtime modules. */
export const agentRuntimeFlagsConfig = adOneOrchestrationFlags;

void envInt;
