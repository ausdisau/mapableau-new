import { minAuthority } from "@/lib/ai/platform/agents/authority";
import { authoriseDelegation } from "@/lib/ai/platform/orchestration/delegation";
import {
  assertNoParticipantLeakIntoMarketing,
  assertSamePurposeDomain,
  purposeDomainForWorkflowAgentKey,
} from "@/lib/ai/platform/orchestration/purpose-domain";
import type { RuntimeAgentKind } from "@/lib/ai/platform/orchestration/types";
import type { AuthorityCeiling } from "@/lib/ai/platform/types/authority";

export type PlatformHandoffDecision =
  | {
      allowed: true;
      targetAgentKey: string;
      nextDepth: number;
      nextPath: string[];
      effectiveAuthority: AuthorityCeiling;
    }
  | { allowed: false; code: string; message: string };

/**
 * Structured A2A handoff: purpose-domain deny + circularity/depth + authority min.
 * Receivers cannot raise authority.
 */
export function authorisePlatformHandoff(input: {
  fromAgentKey: string;
  toKind: RuntimeAgentKind;
  currentDepth: number;
  delegationPath: string[];
  missionAuthority?: AuthorityCeiling;
  sourceAuthority?: AuthorityCeiling;
  targetAuthority?: AuthorityCeiling;
  capabilityAuthority?: AuthorityCeiling;
  participantId?: string | null;
  maxDepth?: number;
}): PlatformHandoffDecision {
  const fromDomain = purposeDomainForWorkflowAgentKey(input.fromAgentKey);
  const toDomain =
    input.toKind === "content" || input.toKind === "growth_analytics"
      ? "growth"
      : input.toKind === "evolution_seo"
        ? "evolution"
        : "care";

  const domain = assertSamePurposeDomain({
    source: fromDomain,
    target: toDomain,
  });
  if (!domain.allowed) {
    return {
      allowed: false,
      code: domain.code ?? "cross_domain_denied",
      message: domain.message ?? "Cross-domain handoff denied",
    };
  }

  const leak = assertNoParticipantLeakIntoMarketing({
    purposeDomain: toDomain,
    participantId: input.participantId,
  });
  if (!leak.allowed) {
    return {
      allowed: false,
      code: leak.code ?? "participant_leak",
      message: leak.message ?? "Participant leak blocked",
    };
  }

  const delegation = authoriseDelegation({
    fromAgentKey: input.fromAgentKey,
    toKind: input.toKind,
    currentDepth: input.currentDepth,
    delegationPath: input.delegationPath,
    maxDepth: input.maxDepth,
  });
  if (!delegation.allowed) {
    return delegation;
  }

  const effectiveAuthority = minAuthority(
    input.missionAuthority ?? "DRAFT_ONLY",
    input.sourceAuthority ?? "DRAFT_ONLY",
    input.targetAuthority ?? "DRAFT_ONLY",
    input.capabilityAuthority ?? "DRAFT_ONLY",
  );

  return {
    allowed: true,
    targetAgentKey: delegation.targetAgentKey,
    nextDepth: delegation.nextDepth,
    nextPath: delegation.nextPath,
    effectiveAuthority,
  };
}
