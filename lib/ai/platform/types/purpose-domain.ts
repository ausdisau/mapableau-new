/**
 * AD One purpose-domain partition. Cross-domain reads default deny.
 */
export const AGENT_PURPOSE_DOMAINS = [
  "care",
  "growth",
  "evolution",
  "research",
  "finance_ops",
  "development",
] as const;

export type AgentPurposeDomain = (typeof AGENT_PURPOSE_DOMAINS)[number];
