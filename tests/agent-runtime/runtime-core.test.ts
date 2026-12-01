import { beforeEach, describe, expect, it } from "vitest";

import { evaluateBudget } from "@/lib/agent-runtime/budget";
import { authoriseDelegation } from "@/lib/agent-runtime/delegation";
import {
  authoriseAgentAction,
  assertAgentCannotSelfApproveSchedule,
} from "@/lib/agent-runtime/governance";
import { runAgentRuntimeHeartbeat } from "@/lib/agent-runtime/heartbeat";
import { canTransitionLifecycle } from "@/lib/agent-runtime/lifecycle";
import {
  claimNextRuntimeJob,
  enqueueRuntimeJob,
  completeRuntimeJob,
} from "@/lib/agent-runtime/queue";
import {
  decideScheduleRequest,
  requestFutureActivation,
} from "@/lib/agent-runtime/schedule-requests";
import {
  AgentRuntimeStore,
  resetAgentRuntimeStoreForTests,
} from "@/lib/agent-runtime/store";
import { processRuntimeWorkerTick } from "@/lib/agent-runtime/worker";
import { createOpenAiAutomationDryRun } from "@/lib/agent-runtime/adapters/openai-automations";
import { openaiAutomationsToolPolicy } from "@/lib/agent-runtime/adapters/openai-automations";

describe("AD Agent Runtime core", () => {
  let store: AgentRuntimeStore;

  beforeEach(() => {
    resetAgentRuntimeStoreForTests();
    store = new AgentRuntimeStore();
  });

  it("deduplicates activations by idempotency key", () => {
    const a = enqueueRuntimeJob(
      {
        agentKey: "growth-analytics",
        jobType: "growth.analytics_cycle",
        idempotencyKey: "dup-1",
        actor: "human:admin",
      },
      store,
    );
    const b = enqueueRuntimeJob(
      {
        agentKey: "growth-analytics",
        jobType: "growth.analytics_cycle",
        idempotencyKey: "dup-1",
        actor: "human:admin",
      },
      store,
    );
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) {
      expect(b.duplicate).toBe(true);
      expect(a.job.id).toBe(b.job.id);
    }
  });

  it("reclaims expired leases", () => {
    const now = new Date("2026-12-01T00:00:00.000Z");
    enqueueRuntimeJob(
      {
        agentKey: "content",
        jobType: "content.generate_draft",
        idempotencyKey: "lease-1",
        actor: "human:admin",
        notBefore: now.toISOString(),
      },
      store,
    );
    const claimed = claimNextRuntimeJob({
      owner: "w1",
      now,
      leaseTtlMs: 1000,
      store,
    });
    expect(claimed).not.toBeNull();
    const later = new Date(now.getTime() + 5000);
    const reclaimed = claimNextRuntimeJob({
      owner: "w2",
      now: later,
      leaseTtlMs: 1000,
      store,
    });
    expect(reclaimed?.lease.owner).toBe("w2");
  });

  it("rejects circular delegation and depth overflow", () => {
    const circular = authoriseDelegation({
      fromAgentKey: "growth-analytics",
      toKind: "content",
      currentDepth: 0,
      delegationPath: ["growth-analytics", "content"],
    });
    expect(circular.allowed).toBe(false);
    if (!circular.allowed) expect(circular.code).toBe("circular_delegation");

    const deep = authoriseDelegation({
      fromAgentKey: "growth-analytics",
      toKind: "content",
      currentDepth: 2,
      delegationPath: ["growth-analytics"],
      maxDepth: 2,
    });
    expect(deep.allowed).toBe(false);
  });

  it("rejects budget exhaustion", () => {
    const result = evaluateBudget({
      agentKey: "growth-analytics",
      requestedTokens: 1000,
      globalSpent: 99_500,
      agentSpent: 0,
      globalLimit: 100_000,
    });
    expect(result.allowed).toBe(false);
  });

  it("blocks agent governance mutations and self-approved schedules", () => {
    const gov = authoriseAgentAction({
      actor: "agent",
      action: "mutate_governance_policy",
    });
    expect(gov.allowed).toBe(false);

    const self = assertAgentCannotSelfApproveSchedule(
      "agent:growth-analytics",
      "agent:growth-analytics",
    );
    expect(self.allowed).toBe(false);

    const req = requestFutureActivation({
      agentKey: "growth-analytics",
      runAt: new Date().toISOString(),
      reason: "test",
      jobType: "growth.evaluate_outcome",
      actor: "agent:growth-analytics",
      store,
    });
    expect(req.ok).toBe(true);
    if (req.ok) {
      const denied = decideScheduleRequest({
        requestId: req.request.id,
        decision: "approved",
        actor: "agent:growth-analytics",
        store,
      });
      expect(denied.ok).toBe(false);
    }
  });

  it("honours emergency shutdown", async () => {
    store.emergencyPaused = true;
    const hb = await runAgentRuntimeHeartbeat({ force: true, store });
    expect(hb.skipped).toBe(true);
    const worker = await processRuntimeWorkerTick({ force: true, store });
    expect(worker.skipped).toBe(true);
  });

  it("runs Growth Analytics → Content synthetic loop to dormancy", async () => {
    enqueueRuntimeJob(
      {
        agentKey: "growth-analytics",
        jobType: "growth.analytics_cycle",
        idempotencyKey: "slice-1",
        actor: "human:admin",
      },
      store,
    );

    const first = await processRuntimeWorkerTick({
      force: true,
      store,
      maxJobs: 1,
    });
    expect(first.processed).toBe(1);
    expect(first.results[0]?.ok).toBe(true);
    expect(store.agentStates.get("growth-analytics")).toBe("dormant");
    expect(store.scheduleRequests.some((r) => r.status === "pending")).toBe(
      true,
    );

    const second = await processRuntimeWorkerTick({
      force: true,
      store,
      maxJobs: 2,
    });
    expect(second.processed).toBeGreaterThanOrEqual(1);
    const contentJob = store.jobs.find((j) => j.agentKey === "content");
    expect(contentJob?.status).toBe("succeeded");
  });

  it("keeps OpenAI automations off-model and dry-run only", () => {
    expect(openaiAutomationsToolPolicy().exposeAutomationsToolToLlm).toBe(
      false,
    );
    const result = createOpenAiAutomationDryRun({
      type: "periodic",
      name: "test",
      expression: "0 10 * * *",
    });
    expect(result.ok).toBe(false);
  });

  it("supports lifecycle happy path", () => {
    expect(canTransitionLifecycle("dormant", "activating")).toBe(true);
    expect(canTransitionLifecycle("running", "dormant")).toBe(true);
    expect(canTransitionLifecycle("cancelled", "running")).toBe(false);
  });

  it("completes cancelled jobs", () => {
    const enq = enqueueRuntimeJob(
      {
        agentKey: "content",
        jobType: "content.generate_draft",
        idempotencyKey: "cancel-me",
        actor: "human:admin",
      },
      store,
    );
    expect(enq.ok).toBe(true);
    if (enq.ok) {
      completeRuntimeJob({ jobId: enq.job.id, status: "cancelled", store });
      expect(
        store.jobs.find((j) => j.id === enq.job.id)?.status,
      ).toBe("cancelled");
    }
  });
});
