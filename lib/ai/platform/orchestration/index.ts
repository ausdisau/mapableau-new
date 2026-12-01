/**
 * AD One platform orchestration — canonical SoT for durable activation.
 * CareOS eight-agent registry remains in lib/ai/platform/agents.
 */
export {
  adOneOrchestrationFlags,
  agentRuntimeFlagsConfig,
} from "@/lib/ai/platform/orchestration/config/flags";
export {
  AGENT_PURPOSE_DOMAINS,
  assertSamePurposeDomain,
  assertNoParticipantLeakIntoMarketing,
  purposeDomainForWorkflowAgentKey,
} from "@/lib/ai/platform/orchestration/purpose-domain";
export type { AgentPurposeDomain } from "@/lib/ai/platform/orchestration/purpose-domain";
export {
  engageOrchestrationEmergencyPause,
  clearOrchestrationEmergencyPause,
  engageDurableCapabilityKill,
  isOrchestrationKilled,
  listDurableKillRecords,
  resetDurableKillLedgerForTests,
} from "@/lib/ai/platform/orchestration/durable-kill";
export { authorisePlatformHandoff } from "@/lib/ai/platform/orchestration/handoffs";
export {
  writeDomainMemory,
  readDomainMemory,
} from "@/lib/ai/platform/orchestration/shared-memory";
export { listRuntimeAgents, requireRuntimeAgent } from "@/lib/ai/platform/orchestration/registry";
export { runAgentRuntimeHeartbeat as runPlatformOrchestrationHeartbeat } from "@/lib/ai/platform/orchestration/heartbeat";
export { processRuntimeWorkerTick as processOrchestrationWorkerTick } from "@/lib/ai/platform/orchestration/worker";
export {
  enqueueRuntimeJob as enqueueOrchestrationJob,
  claimNextRuntimeJob as claimNextOrchestrationJob,
  cancelRuntimeJob as cancelOrchestrationJob,
} from "@/lib/ai/platform/orchestration/queue";
export {
  requestFutureActivation,
  decideScheduleRequest,
} from "@/lib/ai/platform/orchestration/schedule-requests";
export { getAgentRuntimeDashboardStatus as getOrchestrationDashboardStatus } from "@/lib/ai/platform/orchestration/status";
export {
  getAgentRuntimeStore as getOrchestrationStore,
  resetAgentRuntimeStoreForTests as resetOrchestrationStoreForTests,
} from "@/lib/ai/platform/orchestration/store";
export { authoriseDelegation } from "@/lib/ai/platform/orchestration/delegation";
export { evaluateBudget } from "@/lib/ai/platform/orchestration/budget";
export { authoriseAgentAction } from "@/lib/ai/platform/orchestration/governance";
export { runGrowthCollaborationSlice } from "@/lib/ai/platform/orchestration/workflows/growth-collaboration";
