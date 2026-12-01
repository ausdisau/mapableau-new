import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeEach, describe, expect, it } from "vitest";

import {
  MAPABLE_OPERATIONAL_AGENT_IDS,
  validateMapAbleAgentRegistry,
} from "@/lib/ai/platform/agents";
import { getAiCapability } from "@/lib/ai/platform/capabilities/registry";
import {
  assertNoParticipantLeakIntoMarketing,
  authorisePlatformHandoff,
  engageOrchestrationEmergencyPause,
  isOrchestrationKilled,
  resetDurableKillLedgerForTests,
  runGrowthCollaborationSlice,
} from "@/lib/ai/platform/orchestration";
import {
  claimNextRuntimeJob,
  enqueueRuntimeJob,
} from "@/lib/ai/platform/orchestration/queue";
import {
  AgentRuntimeStore,
  resetAgentRuntimeStoreForTests,
} from "@/lib/ai/platform/orchestration/store";
import { canTransitionOrchestrationAgentRun } from "@/lib/ai/agent-ops/agent-run-service";

describe("AD One orchestration", () => {
  beforeEach(() => {
    resetAgentRuntimeStoreForTests();
    resetDurableKillLedgerForTests();
  });

  it("keeps exactly eight CareOS operational agents", () => {
    expect(MAPABLE_OPERATIONAL_AGENT_IDS).toHaveLength(8);
    expect(validateMapAbleAgentRegistry().ok).toBe(true);
  });

  it("seeds growth/evolution/development capabilities without new CareOS agents", () => {
    expect(getAiCapability("growth.analytics.cycle")?.purposeDomain).toBe(
      "growth",
    );
    expect(getAiCapability("growth.content.draft")?.authorityCeiling).toBe(
      "DRAFT_ONLY",
    );
    expect(getAiCapability("evolution.seo.repair")?.purposeDomain).toBe(
      "evolution",
    );
    expect(
      getAiCapability("development.cursor.preflight")?.authorityCeiling,
    ).toBe("READ_ONLY_EXPLAIN");
  });

  it("architecture SoT lives under lib/ai/platform/orchestration", () => {
    const shim = readFileSync(
      join(process.cwd(), "lib/agent-runtime/index.ts"),
      "utf8",
    );
    expect(shim).toContain("lib/ai/platform/orchestration");
    expect(shim).toContain("Compat shim");
  });

  it("blocks participant identifiers from growth workflows", () => {
    const denied = assertNoParticipantLeakIntoMarketing({
      purposeDomain: "growth",
      participantId: "participant_123",
    });
    expect(denied.allowed).toBe(false);

    const ok = assertNoParticipantLeakIntoMarketing({
      purposeDomain: "growth",
      participantId: null,
      careContextKeys: ["windowDay", "brandExternalId"],
    });
    expect(ok.allowed).toBe(true);
  });

  it("authorises platform handoffs with authority min and rejects cycles", () => {
    const allowed = authorisePlatformHandoff({
      fromAgentKey: "growth-analytics",
      toKind: "content",
      currentDepth: 0,
      delegationPath: ["growth-analytics"],
      missionAuthority: "DRAFT_ONLY",
      sourceAuthority: "DRAFT_ONLY",
      targetAuthority: "DRAFT_ONLY",
      capabilityAuthority: "DRAFT_ONLY",
    });
    expect(allowed.allowed).toBe(true);
    if (allowed.allowed) {
      expect(allowed.effectiveAuthority).toBe("DRAFT_ONLY");
    }

    const cycle = authorisePlatformHandoff({
      fromAgentKey: "growth-analytics",
      toKind: "content",
      currentDepth: 0,
      delegationPath: ["growth-analytics", "content"],
    });
    expect(cycle.allowed).toBe(false);
  });

  it("reclaims expired leases for concurrency safety", () => {
    const store = new AgentRuntimeStore();
    const enq = enqueueRuntimeJob(
      {
        agentKey: "growth-analytics",
        jobType: "growth.analytics_cycle",
        idempotencyKey: "lease-1",
        notBefore: new Date(0).toISOString(),
        actor: "human:admin",
      },
      store,
    );
    expect(enq.ok).toBe(true);

    const first = claimNextRuntimeJob({
      owner: "worker-a",
      now: new Date("2026-01-01T00:00:00.000Z"),
      leaseTtlMs: 1000,
      store,
    });
    expect(first).not.toBeNull();

    const second = claimNextRuntimeJob({
      owner: "worker-b",
      now: new Date("2026-01-01T00:00:02.000Z"),
      leaseTtlMs: 1000,
      store,
    });
    expect(second).not.toBeNull();
    expect(second?.lease.owner).toBe("worker-b");
  });

  it("runs synthetic growth collaboration through platform when forced", async () => {
    const result = await runGrowthCollaborationSlice({
      force: true,
      resetStore: true,
      now: new Date("2026-12-01T00:00:00.000Z"),
    });
    expect(result.ok).toBe(true);
    expect(result.skipped).toBe(false);
    expect(result.steps).toContain("capabilities_registered");
    expect(result.heartbeat.worker.processed).toBeGreaterThan(0);
  });

  it("enforces durable emergency pause", () => {
    engageOrchestrationEmergencyPause({
      actor: "human:admin",
      reason: "test pause",
    });
    const killed = isOrchestrationKilled();
    expect(killed.killed).toBe(true);
  });

  it("supports orchestration AgentRun lifecycle transitions", () => {
    expect(canTransitionOrchestrationAgentRun("queued", "leased")).toBe(true);
    expect(canTransitionOrchestrationAgentRun("leased", "waiting")).toBe(true);
    expect(canTransitionOrchestrationAgentRun("completed", "queued")).toBe(
      false,
    );
  });
});
