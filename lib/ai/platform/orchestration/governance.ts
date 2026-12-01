import type { HighImpactAction } from "@/lib/ai/platform/orchestration/types";

export type GovernanceDecision =
  | { allowed: true }
  | { allowed: false; code: string; message: string };

const AGENT_FORBIDDEN_ACTIONS: HighImpactAction[] = [
  "mutate_scheduler_permissions",
  "mutate_protected_objective",
  "mutate_execution_limits",
  "mutate_governance_policy",
  "public_content_publish",
  "production_code_deploy",
  "ad_spend",
];

/**
 * Independent authorisation: agents cannot modify governance or take
 * high-impact actions without an explicit human approval record.
 */
export function authoriseAgentAction(input: {
  actor: "agent" | "human_admin" | "system";
  action: HighImpactAction | "enqueue_job" | "request_schedule" | "delegate";
  humanApprovalId?: string | null;
}): GovernanceDecision {
  if (input.actor === "human_admin") {
    return { allowed: true };
  }

  if (input.action === "enqueue_job" || input.action === "request_schedule") {
    return { allowed: true };
  }

  if (input.action === "delegate") {
    return { allowed: true };
  }

  if (
    AGENT_FORBIDDEN_ACTIONS.includes(input.action as HighImpactAction) &&
    !input.humanApprovalId
  ) {
    return {
      allowed: false,
      code: "high_impact_requires_approval",
      message: `Action ${input.action} requires explicit human approval`,
    };
  }

  if (
    input.actor === "agent" &&
    (input.action === "mutate_scheduler_permissions" ||
      input.action === "mutate_protected_objective" ||
      input.action === "mutate_execution_limits" ||
      input.action === "mutate_governance_policy")
  ) {
    return {
      allowed: false,
      code: "governance_immutable_by_agent",
      message:
        "Agents must not independently modify scheduler permissions, protected objectives, limits, or governance policies",
    };
  }

  return { allowed: true };
}

export function assertAgentCannotSelfApproveSchedule(
  requesterActor: string,
  approverActor: string,
): GovernanceDecision {
  if (requesterActor.startsWith("agent:") && requesterActor === approverActor) {
    return {
      allowed: false,
      code: "self_approval_forbidden",
      message: "Agents cannot approve their own schedule requests",
    };
  }
  return { allowed: true };
}
