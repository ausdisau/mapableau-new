export {
  evolutionConfig,
  isEvolutionOperational,
  isEvolutionTelemetryLiveAllowed,
  isEvolutionSyntheticAllowed,
  isEvolutionInvestigationAllowed,
  isEvolutionRepairAllowed,
  isEvolutionAutonomousReleaseAllowed,
} from "@/lib/config/evolution";

export {
  EvolutionTelemetryEventSchema,
  EVOLUTION_FORBIDDEN_PAYLOAD_KEYS,
  EVOLUTION_ALLOWED_MODULES,
} from "./telemetry/schema";
export { ingestEvolutionTelemetry } from "./telemetry/ingest";
export { emitSearchEvolutionTelemetry } from "./telemetry/search-emitter";

export {
  evaluatePatchPathPolicy,
  isProtectedEvolutionPath,
  EVOLUTION_PROTECTED_PATH_PREFIXES,
  EVOLUTION_SEARCH_ALLOWLIST_PREFIXES,
} from "./policy/protected-paths";
export {
  evaluateCandidatePatchEligibility,
  assertCannotMergeOwnPullRequests,
  EVOLUTION_HARD_PROHIBITIONS,
} from "./policy/release-controls";

export {
  runAllowlistedEvolutionQuery,
  querySearchErrorRateByRoute,
  querySearchWorkflowFailures,
  querySearchDeploymentCorrelation,
  EVOLUTION_ALLOWLISTED_QUERY_IDS,
} from "./agent/queries";
export { runEvolutionInvestigation } from "./agent/investigate";
export {
  sanitiseUntrustedText,
  containsPromptInjection,
} from "./agent/prompt-injection";

export { runEvolutionAggregation } from "./jobs/aggregate";
export { runEvolutionA11yScan } from "./jobs/a11y-scan";
export { runEvolutionConsolidation } from "./jobs/consolidate";
export {
  acquireEvolutionJobLease,
  completeEvolutionJobLease,
  buildIdempotencyKey,
  hourWindowIso,
  weekWindowIso,
  listMissedEvolutionRuns,
} from "./jobs/leases";
export {
  isEvolutionPaused,
  setEvolutionPaused,
  getEvolutionControlState,
} from "./jobs/control-state";

export { prepareEvolutionRepairCandidate } from "./repair/candidate";
export {
  evaluateEvolutionConsent,
  rejectsProhibitedObjective,
} from "./guardian/consent-bridge";
export { evaluateEvolutionGovernance } from "./guardian/governance";
