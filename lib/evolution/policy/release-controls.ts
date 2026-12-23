/**
 * Deterministic release controls outside the AI model.
 * Autonomous agents must not merge, deploy, weaken CI, or raise budgets.
 */

import {
  evolutionConfig,
  isEvolutionAutonomousReleaseAllowed,
  isEvolutionOperational,
  isEvolutionRepairAllowed,
} from "@/lib/config/evolution";

import {
  evaluatePatchPathPolicy,
  type PathPolicyResult,
} from "./protected-paths";

export type ReleaseControlDenialReason =
  | "evolution_disabled_or_paused"
  | "repair_disabled"
  | "autonomous_release_disabled"
  | "protected_or_out_of_scope_paths"
  | "merge_forbidden"
  | "production_deploy_forbidden"
  | "production_migration_forbidden"
  | "ci_weakening_forbidden"
  | "budget_self_modification_forbidden"
  | "insufficient_evidence"
  | "budget_exhausted"
  | "timeout_exhausted"
  | "duplicate_or_overlapping_work";

export type ReleaseControlResult =
  | { allowed: true }
  | { allowed: false; reason: ReleaseControlDenialReason; detail?: string };

export function assertCannotMergeOwnPullRequests(): ReleaseControlResult {
  return {
    allowed: false,
    reason: "merge_forbidden",
    detail: "Evolution agents must never merge their own pull requests.",
  };
}

export function assertCannotDeployProduction(): ReleaseControlResult {
  return {
    allowed: false,
    reason: "production_deploy_forbidden",
    detail: "Evolution agents must never deploy directly to production.",
  };
}

export function assertCannotRunProductionMigrations(): ReleaseControlResult {
  return {
    allowed: false,
    reason: "production_migration_forbidden",
    detail: "Evolution agents must never execute production database migrations.",
  };
}

export function assertCannotWeakenCi(): ReleaseControlResult {
  return {
    allowed: false,
    reason: "ci_weakening_forbidden",
    detail: "Evolution agents must not alter CI enforcement or weaken tests.",
  };
}

export function evaluateCandidatePatchEligibility(input: {
  filePaths: string[];
  evidenceComplete: boolean;
  costUnitsUsed: number;
  timedOut: boolean;
  highImpactEscalated: boolean;
}): ReleaseControlResult {
  if (!isEvolutionOperational()) {
    return { allowed: false, reason: "evolution_disabled_or_paused" };
  }
  if (!isEvolutionRepairAllowed()) {
    return { allowed: false, reason: "repair_disabled" };
  }
  // v0.1: autonomous release stays off; draft PRs still require human merge.
  if (isEvolutionAutonomousReleaseAllowed()) {
    // Even if flipped, merge/deploy remain forbidden by hard controls below.
  }
  if (input.timedOut) {
    return { allowed: false, reason: "timeout_exhausted" };
  }
  if (input.costUnitsUsed > evolutionConfig.repairBudgetUnits) {
    return { allowed: false, reason: "budget_exhausted" };
  }
  if (!input.evidenceComplete) {
    return { allowed: false, reason: "insufficient_evidence" };
  }
  if (input.highImpactEscalated) {
    return {
      allowed: false,
      reason: "insufficient_evidence",
      detail: "High-impact change escalated for human review — no autonomous patch.",
    };
  }

  const pathResult: PathPolicyResult = evaluatePatchPathPolicy(input.filePaths);
  if (!pathResult.allowed) {
    return {
      allowed: false,
      reason: "protected_or_out_of_scope_paths",
      detail: pathResult.reason,
    };
  }

  // Draft PR creation is allowed when repair is enabled; merge never is.
  return { allowed: true };
}

export function evaluateDraftPrAllowed(
  eligibility: ReleaseControlResult,
): ReleaseControlResult {
  if (!eligibility.allowed) return eligibility;
  // Creating a draft PR is the ceiling for v0.1.
  if (evolutionConfig.autonomousRelease) {
    // Flag present for ops visibility, but merge remains forbidden.
  }
  return { allowed: true };
}

export const EVOLUTION_HARD_PROHIBITIONS = [
  "merge_own_pull_requests",
  "modify_protected_branches",
  "alter_ci_enforcement",
  "change_own_permissions_or_budgets",
  "modify_auth_consent_payment_funding_safety_matching",
  "access_production_participant_records",
  "execute_production_database_migrations",
  "deploy_directly_to_production",
] as const;
