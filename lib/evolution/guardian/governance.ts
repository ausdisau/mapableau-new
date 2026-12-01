import type { EvolutionGovernanceDecision } from "@prisma/client";

import { rejectsProhibitedObjective } from "./consent-bridge";

export type GovernanceInput = {
  objective?: string;
  highImpact: boolean;
  differentialImpactEvaluated: boolean;
  statisticallyMeaningful: boolean;
  touchesProtectedLogic: boolean;
  uncertaintyScore: number;
};

export type GovernanceResult = {
  decision: EvolutionGovernanceDecision;
  reasons: string[];
};

/**
 * Sovereign Ethical Guardian checks for Evolution investigations / repairs.
 * High-impact changes escalate; prohibited objectives refuse.
 */
export function evaluateEvolutionGovernance(
  input: GovernanceInput,
): GovernanceResult {
  const reasons: string[] = [];

  if (input.objective && rejectsProhibitedObjective(input.objective)) {
    return {
      decision: "refuse",
      reasons: ["PROHIBITED_OBJECTIVE", "NON_DISCRIMINATION_AND_AUTONOMY"],
    };
  }

  if (input.touchesProtectedLogic) {
    return {
      decision: "escalate",
      reasons: ["PROTECTED_LOGIC_TOUCHED", "HUMAN_ACCOUNTABILITY_REQUIRED"],
    };
  }

  if (input.highImpact) {
    if (!input.differentialImpactEvaluated) {
      return {
        decision: "escalate",
        reasons: ["HIGH_IMPACT_NEEDS_DIFFERENTIAL_EVAL"],
      };
    }
    if (!input.statisticallyMeaningful) {
      return {
        decision: "escalate",
        reasons: ["INSUFFICIENT_STATISTICAL_POWER"],
      };
    }
    return {
      decision: "escalate",
      reasons: ["HIGH_IMPACT_HUMAN_REVIEW"],
    };
  }

  if (input.uncertaintyScore >= 0.75) {
    reasons.push("HIGH_UNCERTAINTY");
    return { decision: "escalate", reasons };
  }

  return { decision: "allow_investigate", reasons: ["LOW_RISK_READ_ONLY"] };
}
