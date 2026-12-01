import { getAiCapability } from "@/lib/ai/platform/capabilities/registry";
import { evaluateBudget } from "@/lib/ai/platform/orchestration/budget";
import { authorisePlatformHandoff } from "@/lib/ai/platform/orchestration/handoffs";
import { assertTransitionLifecycle } from "@/lib/ai/platform/orchestration/lifecycle";
import {
  writeAgentMemory,
  writeAgentReflection,
} from "@/lib/ai/platform/orchestration/memory";
import { assertNoParticipantLeakIntoMarketing } from "@/lib/ai/platform/orchestration/purpose-domain";
import { enqueueRuntimeJob } from "@/lib/ai/platform/orchestration/queue";
import { requestFutureActivation } from "@/lib/ai/platform/orchestration/schedule-requests";
import type { AgentRuntimeStore } from "@/lib/ai/platform/orchestration/store";
import type { RuntimeJobRecord } from "@/lib/ai/platform/orchestration/types";
import { isCapabilityKilled } from "@/lib/ai/platform/policies/kill-switches";
import { resolveMarketingProvider } from "@/lib/growth/providers/factory";

export type GrowthAnalyticsResult = {
  ok: boolean;
  steps: string[];
  errors: string[];
  hypothesis?: string;
  delegatedJobId?: string;
  scheduleRequestId?: string;
};

/**
 * AD Growth Analytics Agent vertical slice (deterministic / synthetic default).
 */
export async function runGrowthAnalyticsAgent(input: {
  job: RuntimeJobRecord;
  store: AgentRuntimeStore;
}): Promise<GrowthAnalyticsResult> {
  const steps: string[] = [];
  const errors: string[] = [];
  const agentKey = "growth-analytics";

  const leak = assertNoParticipantLeakIntoMarketing({
    purposeDomain: "growth",
    participantId:
      typeof input.job.payload.participantId === "string"
        ? input.job.payload.participantId
        : null,
    careContextKeys: Object.keys(input.job.payload),
  });
  if (!leak.allowed) {
    errors.push(leak.message ?? "participant leak blocked");
    return { ok: false, steps, errors };
  }

  const analyticsCap = getAiCapability("growth.analytics.cycle");
  if (analyticsCap && isCapabilityKilled(analyticsCap.key)) {
    errors.push("growth.analytics.cycle capability kill switch engaged");
    return { ok: false, steps, errors };
  }

  const budget = evaluateBudget({
    agentKey,
    requestedTokens: 500,
    globalSpent: input.store.totalTokens(),
    agentSpent: input.store.totalTokens(agentKey),
  });
  if (!budget.allowed) {
    errors.push(budget.message);
    return { ok: false, steps, errors };
  }
  input.store.budgets.push({
    id: cryptoRandom(),
    agentKey,
    tokens: 500,
    reason: "growth_analytics_activation",
    createdAt: new Date().toISOString(),
  });
  steps.push("budget_ok");

  assertTransitionLifecycle("dormant", "activating");
  assertTransitionLifecycle("activating", "running");
  input.store.agentStates.set(agentKey, "running");
  steps.push("lifecycle_running");

  const provider = resolveMarketingProvider();
  const brands = await provider.discoverBrands();
  const connected = brands.find((b) => b.connected) ?? brands[0];
  if (!connected) {
    errors.push("No brands discovered");
    input.store.agentStates.set(agentKey, "failed");
    return { ok: false, steps, errors };
  }
  steps.push(`brand:${connected.externalBrandId}`);

  const window = {
    startUtc: new Date(Date.now() - 86400000).toISOString(),
    endUtc: new Date().toISOString(),
  };
  const metrics = await provider.fetchAggregateMetrics({
    brandExternalId: connected.externalBrandId,
    metricKeys: ["impressions", "engagements", "link_clicks"],
    window,
  });
  writeAgentMemory({
    agentKey,
    key: "last_metrics",
    value: JSON.stringify(metrics),
    untrusted: true,
    store: input.store,
  });
  steps.push(`metrics:${metrics.length}`);

  const hypothesis =
    "Plain-language LinkedIn posts explaining MapAble discovery features may increase meaningful enquiries versus vanity clicks. Competing explanation: seasonal traffic.";
  writeAgentReflection({
    agentKey,
    jobId: input.job.id,
    content: hypothesis,
    untrusted: false,
    store: input.store,
  });
  steps.push("hypothesis_formed");

  const handoff = authorisePlatformHandoff({
    fromAgentKey: agentKey,
    toKind: "content",
    currentDepth: input.job.delegationDepth,
    delegationPath: input.job.delegationPath,
    missionAuthority: "DRAFT_ONLY",
    sourceAuthority: "DRAFT_ONLY",
    targetAuthority: "DRAFT_ONLY",
    capabilityAuthority:
      getAiCapability("growth.content.draft")?.authorityCeiling ?? "DRAFT_ONLY",
  });
  if (!handoff.allowed) {
    errors.push(handoff.message);
    input.store.agentStates.set(agentKey, "failed");
    return { ok: false, steps, errors };
  }
  steps.push(`handoff_authority:${handoff.effectiveAuthority}`);

  const child = enqueueRuntimeJob(
    {
      agentKey: handoff.targetAgentKey,
      jobType: "content.generate_draft",
      payload: {
        hypothesis,
        brandExternalId: connected.externalBrandId,
        parentJobId: input.job.id,
      },
      idempotencyKey: `content:${input.job.id}`,
      parentJobId: input.job.id,
      delegationDepth: handoff.nextDepth,
      delegationPath: handoff.nextPath,
      actor: `agent:${agentKey}`,
    },
    input.store,
  );
  if (!child.ok) {
    errors.push(child.error);
    input.store.agentStates.set(agentKey, "failed");
    return { ok: false, steps, errors };
  }
  steps.push("delegated_content");

  const runAt = new Date(Date.now() + 7 * 86400000).toISOString();
  const schedule = requestFutureActivation({
    agentKey,
    runAt,
    reason: "Outcome evaluation for growth hypothesis",
    jobType: "growth.evaluate_outcome",
    payload: {
      hypothesis,
      brandExternalId: connected.externalBrandId,
      priorJobId: input.job.id,
    },
    actor: `agent:${agentKey}`,
    store: input.store,
  });
  if (!schedule.ok) {
    errors.push(schedule.error);
    input.store.agentStates.set(agentKey, "failed");
    return { ok: false, steps, errors };
  }
  steps.push("schedule_request_pending");

  assertTransitionLifecycle("running", "dormant");
  input.store.agentStates.set(agentKey, "dormant");
  steps.push("dormant");

  return {
    ok: errors.length === 0,
    steps,
    errors,
    hypothesis,
    delegatedJobId: child.job.id,
    scheduleRequestId: schedule.request.id,
  };
}

function cryptoRandom(): string {
  return `budget-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
