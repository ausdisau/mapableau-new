import { openaiAutomationsToolPolicy } from "@/lib/ai/platform/orchestration/adapters/openai-automations";
import { agentRuntimeFlagsConfig } from "@/lib/ai/platform/orchestration/config/flags";
import { listRuntimeAgents } from "@/lib/ai/platform/orchestration/registry";
import {
  getAgentRuntimeStore,
  type AgentRuntimeStore,
} from "@/lib/ai/platform/orchestration/store";

export function getAgentRuntimeDashboardStatus(
  store: AgentRuntimeStore = getAgentRuntimeStore(),
) {
  return {
    enabled: agentRuntimeFlagsConfig.isEnabled(),
    emergencyPaused:
      store.emergencyPaused || agentRuntimeFlagsConfig.isEmergencyPaused(),
    cronEnabled: agentRuntimeFlagsConfig.isCronEnabled(),
    liveExecutionEnabled: agentRuntimeFlagsConfig.isLiveExecutionEnabled(),
    openAiAutomationsEnabled:
      agentRuntimeFlagsConfig.isOpenAiAutomationsEnabled(),
    openaiToolPolicy: openaiAutomationsToolPolicy(),
    limits: {
      maxDelegationDepth: agentRuntimeFlagsConfig.getMaxDelegationDepth(),
      maxRuntimeMs: agentRuntimeFlagsConfig.getMaxRuntimeMs(),
      maxActivationsPerDay: agentRuntimeFlagsConfig.getMaxActivationsPerDay(),
      globalBudgetTokens: agentRuntimeFlagsConfig.getGlobalBudgetTokens(),
      perAgentBudgetTokens: agentRuntimeFlagsConfig.getPerAgentBudgetTokens(),
    },
    agents: listRuntimeAgents().map((a) => ({
      ...a,
      lifecycle: store.agentStates.get(a.key) ?? "dormant",
      tokensSpent: store.totalTokens(a.key),
    })),
    jobs: store.jobs.slice(-50).reverse(),
    leases: store.leases,
    scheduleRequests: store.scheduleRequests.slice().reverse(),
    objectives: store.objectives,
    audits: store.audits.slice(0, 40),
    budgets: {
      globalSpent: store.totalTokens(),
      ledger: store.budgets.slice(-30).reverse(),
    },
    outboxPending: store.outbox.filter((e) => !e.publishedAt).length,
  };
}
