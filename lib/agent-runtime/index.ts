/**
 * Compat shim — AD One absorbed Agent Runtime into lib/ai/platform/orchestration.
 * Do not add new SoT logic here. See ADR-AD-ONE-001.
 */
export {
  agentRuntimeFlagsConfig,
  adOneOrchestrationFlags,
} from "@/lib/ai/platform/orchestration/config/flags";
export { listRuntimeAgents, requireRuntimeAgent } from "@/lib/ai/platform/orchestration/registry";
export { runAgentRuntimeHeartbeat } from "@/lib/ai/platform/orchestration/heartbeat";
export { processRuntimeWorkerTick } from "@/lib/ai/platform/orchestration/worker";
export {
  enqueueRuntimeJob,
  claimNextRuntimeJob,
  cancelRuntimeJob,
} from "@/lib/ai/platform/orchestration/queue";
export {
  requestFutureActivation,
  decideScheduleRequest,
} from "@/lib/ai/platform/orchestration/schedule-requests";
export { getAgentRuntimeDashboardStatus } from "@/lib/ai/platform/orchestration/status";
export {
  getAgentRuntimeStore,
  resetAgentRuntimeStoreForTests,
} from "@/lib/ai/platform/orchestration/store";
export { authoriseDelegation } from "@/lib/ai/platform/orchestration/delegation";
export { authorisePlatformHandoff } from "@/lib/ai/platform/orchestration/handoffs";
export { evaluateBudget } from "@/lib/ai/platform/orchestration/budget";
export { authoriseAgentAction } from "@/lib/ai/platform/orchestration/governance";
export {
  engageOrchestrationEmergencyPause,
  isOrchestrationKilled,
} from "@/lib/ai/platform/orchestration/durable-kill";
