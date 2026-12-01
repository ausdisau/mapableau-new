import { getAiCapability } from "@/lib/ai/platform/capabilities/registry";
import { adOneOrchestrationFlags } from "@/lib/ai/platform/orchestration/config/flags";
import { isOrchestrationKilled } from "@/lib/ai/platform/orchestration/durable-kill";
import { runAgentRuntimeHeartbeat } from "@/lib/ai/platform/orchestration/heartbeat";
import { assertNoParticipantLeakIntoMarketing } from "@/lib/ai/platform/orchestration/purpose-domain";
import {
  getAgentRuntimeStore,
  resetAgentRuntimeStoreForTests,
  type AgentRuntimeStore,
} from "@/lib/ai/platform/orchestration/store";
import { isCapabilityKilled } from "@/lib/ai/platform/policies/kill-switches";

export type GrowthCollaborationSliceResult = {
  ok: boolean;
  skipped: boolean;
  message: string;
  steps: string[];
  heartbeat: Awaited<ReturnType<typeof runAgentRuntimeHeartbeat>>;
};

/**
 * Synthetic Growth collaboration through the canonical platform orchestration.
 * Flags default off; force=true for admin/tests. Never publishes.
 */
export async function runGrowthCollaborationSlice(input?: {
  force?: boolean;
  store?: AgentRuntimeStore;
  resetStore?: boolean;
  now?: Date;
  participantId?: string | null;
}): Promise<GrowthCollaborationSliceResult> {
  const steps: string[] = [];
  if (input?.resetStore) {
    resetAgentRuntimeStoreForTests();
  }
  const store = input?.store ?? getAgentRuntimeStore();
  const force = input?.force === true;

  const leak = assertNoParticipantLeakIntoMarketing({
    purposeDomain: "growth",
    participantId: input?.participantId ?? null,
  });
  if (!leak.allowed) {
    return {
      ok: false,
      skipped: true,
      message: leak.message ?? "participant leak blocked",
      steps,
      heartbeat: {
        ok: false,
        skipped: true,
        message: leak.message ?? "blocked",
        enqueuedSeed: false,
        outboxPublished: 0,
        worker: { processed: 0, skipped: true, message: "blocked", results: [] },
      },
    };
  }
  steps.push("privacy_boundary_ok");

  for (const key of ["growth.analytics.cycle", "growth.content.draft"] as const) {
    const cap = getAiCapability(key);
    if (!cap) {
      return {
        ok: false,
        skipped: true,
        message: `Missing seeded capability ${key}`,
        steps,
        heartbeat: {
          ok: false,
          skipped: true,
          message: `missing ${key}`,
          enqueuedSeed: false,
          outboxPublished: 0,
          worker: {
            processed: 0,
            skipped: true,
            message: "missing_capability",
            results: [],
          },
        },
      };
    }
    if (isCapabilityKilled(key)) {
      return {
        ok: false,
        skipped: true,
        message: `Capability killed: ${key}`,
        steps,
        heartbeat: {
          ok: false,
          skipped: true,
          message: `killed ${key}`,
          enqueuedSeed: false,
          outboxPublished: 0,
          worker: {
            processed: 0,
            skipped: true,
            message: "capability_killed",
            results: [],
          },
        },
      };
    }
  }
  steps.push("capabilities_registered");

  const killed = isOrchestrationKilled({ store });
  if (killed.killed && !force) {
    return {
      ok: true,
      skipped: true,
      message: `Orchestration killed: ${killed.reasons.join(",")}`,
      steps,
      heartbeat: {
        ok: true,
        skipped: true,
        message: killed.reasons.join(","),
        enqueuedSeed: false,
        outboxPublished: 0,
        worker: { processed: 0, skipped: true, message: "killed", results: [] },
      },
    };
  }

  if (!force && !adOneOrchestrationFlags.isEnabled()) {
    return {
      ok: true,
      skipped: true,
      message: "AD One orchestration disabled — skipped",
      steps,
      heartbeat: {
        ok: true,
        skipped: true,
        message: "disabled",
        enqueuedSeed: false,
        outboxPublished: 0,
        worker: {
          processed: 0,
          skipped: true,
          message: "disabled",
          results: [],
        },
      },
    };
  }

  const heartbeat = await runAgentRuntimeHeartbeat({
    force,
    seedAnalytics: true,
    store,
    now: input?.now,
  });
  steps.push(
    heartbeat.skipped ? "heartbeat_skipped" : "heartbeat_ran",
    `worker_processed:${heartbeat.worker.processed}`,
  );

  return {
    ok: heartbeat.ok,
    skipped: heartbeat.skipped,
    message: heartbeat.message,
    steps,
    heartbeat,
  };
}
