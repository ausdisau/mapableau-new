import { agentRuntimeFlagsConfig } from "@/lib/ai/platform/orchestration/config/flags";
import {
  getRuntimeAgentByKind,
  requireRuntimeAgent,
} from "@/lib/ai/platform/orchestration/registry";
import type { RuntimeAgentKind } from "@/lib/ai/platform/orchestration/types";

export type DelegationDecision =
  | {
      allowed: true;
      targetAgentKey: string;
      nextDepth: number;
      nextPath: string[];
    }
  | { allowed: false; code: string; message: string };

export function authoriseDelegation(input: {
  fromAgentKey: string;
  toKind: RuntimeAgentKind;
  currentDepth: number;
  delegationPath: string[];
  maxDepth?: number;
}): DelegationDecision {
  const maxDepth =
    input.maxDepth ?? agentRuntimeFlagsConfig.getMaxDelegationDepth();
  const from = requireRuntimeAgent(input.fromAgentKey);
  const target = getRuntimeAgentByKind(input.toKind);
  if (!target) {
    return {
      allowed: false,
      code: "unknown_delegate_target",
      message: `No agent registered for kind ${input.toKind}`,
    };
  }

  if (!from.allowedDelegateTargets.includes(input.toKind)) {
    return {
      allowed: false,
      code: "delegate_not_allowed",
      message: `${from.key} may not delegate to ${input.toKind}`,
    };
  }

  const nextDepth = input.currentDepth + 1;
  if (nextDepth > maxDepth) {
    return {
      allowed: false,
      code: "delegation_depth_exceeded",
      message: `Delegation depth ${nextDepth} exceeds max ${maxDepth}`,
    };
  }

  if (input.delegationPath.includes(target.key)) {
    return {
      allowed: false,
      code: "circular_delegation",
      message: `Circular delegation detected involving ${target.key}`,
    };
  }

  return {
    allowed: true,
    targetAgentKey: target.key,
    nextDepth,
    nextPath: [...input.delegationPath, target.key],
  };
}
