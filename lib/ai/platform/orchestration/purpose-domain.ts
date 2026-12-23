import {
  AGENT_PURPOSE_DOMAINS,
  type AgentPurposeDomain,
} from "@/lib/ai/platform/types/purpose-domain";

export { AGENT_PURPOSE_DOMAINS, type AgentPurposeDomain };

export type PurposeBoundaryCheck = {
  allowed: boolean;
  code?: string;
  message?: string;
};

/** Default deny when source and target purpose domains differ. */
export function assertSamePurposeDomain(input: {
  source: AgentPurposeDomain;
  target: AgentPurposeDomain;
  allowCrossDomain?: boolean;
}): PurposeBoundaryCheck {
  if (input.allowCrossDomain) {
    return { allowed: true };
  }
  if (input.source === input.target) {
    return { allowed: true };
  }
  return {
    allowed: false,
    code: "cross_domain_denied",
    message: `Cross-domain access denied: ${input.source} → ${input.target}`,
  };
}

/** Care / participant context must not enter marketing purpose domains. */
export function assertNoParticipantLeakIntoMarketing(input: {
  purposeDomain: AgentPurposeDomain;
  participantId?: string | null;
  careContextKeys?: string[];
}): PurposeBoundaryCheck {
  const marketing =
    input.purposeDomain === "growth" || input.purposeDomain === "evolution";
  if (!marketing) return { allowed: true };

  if (input.participantId) {
    return {
      allowed: false,
      code: "participant_data_forbidden",
      message: "Participant identifiers must not enter growth/evolution workflows",
    };
  }

  const keys = input.careContextKeys ?? [];
  const blocked = keys.filter((k) =>
    /participant|ndis|care_request|safeguard|health/i.test(k),
  );
  if (blocked.length > 0) {
    return {
      allowed: false,
      code: "care_context_forbidden",
      message: `Care context keys forbidden in marketing: ${blocked.join(",")}`,
    };
  }

  return { allowed: true };
}

export function purposeDomainForWorkflowAgentKey(
  agentKey: string,
): AgentPurposeDomain {
  if (agentKey.startsWith("growth") || agentKey === "content") return "growth";
  if (agentKey.startsWith("evolution")) return "evolution";
  if (agentKey.startsWith("dev") || agentKey.startsWith("cursor")) {
    return "development";
  }
  return "care";
}
