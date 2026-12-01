import { agentRuntimeFlagsConfig } from "@/lib/ai/platform/orchestration/config/flags";
import { requireRuntimeAgent } from "@/lib/ai/platform/orchestration/registry";

export type BudgetDecision =
  | { allowed: true; remainingGlobal: number; remainingAgent: number }
  | { allowed: false; code: string; message: string };

export function evaluateBudget(input: {
  agentKey: string;
  requestedTokens: number;
  globalSpent: number;
  agentSpent: number;
  globalLimit?: number;
  agentLimit?: number;
}): BudgetDecision {
  const agent = requireRuntimeAgent(input.agentKey);
  const globalLimit =
    input.globalLimit ?? agentRuntimeFlagsConfig.getGlobalBudgetTokens();
  const agentLimit =
    input.agentLimit ??
    Math.min(
      agent.tokenBudget,
      agentRuntimeFlagsConfig.getPerAgentBudgetTokens(),
    );

  const remainingGlobal = globalLimit - input.globalSpent;
  const remainingAgent = agentLimit - input.agentSpent;

  if (input.requestedTokens > remainingGlobal) {
    return {
      allowed: false,
      code: "global_budget_exhausted",
      message: "Global agent runtime token budget exhausted",
    };
  }
  if (input.requestedTokens > remainingAgent) {
    return {
      allowed: false,
      code: "agent_budget_exhausted",
      message: `Per-agent token budget exhausted for ${input.agentKey}`,
    };
  }
  return {
    allowed: true,
    remainingGlobal: remainingGlobal - input.requestedTokens,
    remainingAgent: remainingAgent - input.requestedTokens,
  };
}
