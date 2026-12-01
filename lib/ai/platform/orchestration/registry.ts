import type {
  RuntimeAgentKind,
  RuntimeAgentManifest,
} from "@/lib/ai/platform/orchestration/types";

export const RUNTIME_AGENT_MANIFESTS: RuntimeAgentManifest[] = [
  {
    key: "growth-analytics",
    kind: "growth_analytics",
    displayName: "AD Growth Analytics Agent",
    description:
      "Retrieves aggregate marketing analytics, forms testable hypotheses, and delegates draft generation.",
    allowedDelegateTargets: ["content"],
    maxActivationsPerDay: 24,
    tokenBudget: 20_000,
  },
  {
    key: "content",
    kind: "content",
    displayName: "AD Content Agent",
    description:
      "Generates editorial drafts for human approval. Never publishes publicly without approval.",
    allowedDelegateTargets: [],
    maxActivationsPerDay: 48,
    tokenBudget: 20_000,
  },
  {
    key: "evolution-seo",
    kind: "evolution_seo",
    displayName: "Evolution SEO Agent",
    description:
      "Audits public technical SEO and drafts engineering PRs. No mass location pages.",
    allowedDelegateTargets: [],
    maxActivationsPerDay: 7,
    tokenBudget: 10_000,
  },
];

const byKey = new Map(RUNTIME_AGENT_MANIFESTS.map((m) => [m.key, m]));
const byKind = new Map(RUNTIME_AGENT_MANIFESTS.map((m) => [m.kind, m]));

export function listRuntimeAgents(): RuntimeAgentManifest[] {
  return [...RUNTIME_AGENT_MANIFESTS];
}

export function getRuntimeAgent(
  key: string,
): RuntimeAgentManifest | undefined {
  return byKey.get(key);
}

export function requireRuntimeAgent(key: string): RuntimeAgentManifest {
  const agent = getRuntimeAgent(key);
  if (!agent) throw new Error(`RUNTIME_AGENT_NOT_REGISTERED:${key}`);
  return agent;
}

export function getRuntimeAgentByKind(
  kind: RuntimeAgentKind,
): RuntimeAgentManifest | undefined {
  return byKind.get(kind);
}
