import { agentRuntimeFlagsConfig } from "@/lib/ai/platform/orchestration/config/flags";
import { drainRuntimeOutbox } from "@/lib/ai/platform/orchestration/outbox";
import { enqueueRuntimeJob } from "@/lib/ai/platform/orchestration/queue";
import {
  getAgentRuntimeStore,
  type AgentRuntimeStore,
} from "@/lib/ai/platform/orchestration/store";
import { processRuntimeWorkerTick } from "@/lib/ai/platform/orchestration/worker";

export type HeartbeatResult = {
  ok: boolean;
  skipped: boolean;
  message: string;
  enqueuedSeed: boolean;
  outboxPublished: number;
  worker: Awaited<ReturnType<typeof processRuntimeWorkerTick>>;
};

/**
 * Master heartbeat: optionally seed approved analytics activation,
 * drain outbox, process claimable jobs.
 */
export async function runAgentRuntimeHeartbeat(input?: {
  force?: boolean;
  seedAnalytics?: boolean;
  store?: AgentRuntimeStore;
  now?: Date;
}): Promise<HeartbeatResult> {
  const store = input?.store ?? getAgentRuntimeStore();
  const force = input?.force === true;

  if (store.emergencyPaused || agentRuntimeFlagsConfig.isEmergencyPaused()) {
    return {
      ok: true,
      skipped: true,
      message: "Emergency pause — heartbeat skipped",
      enqueuedSeed: false,
      outboxPublished: 0,
      worker: {
        processed: 0,
        skipped: true,
        message: "paused",
        results: [],
      },
    };
  }

  if (!force && !agentRuntimeFlagsConfig.isCronEnabled()) {
    if (!agentRuntimeFlagsConfig.isEnabled()) {
      return {
        ok: true,
        skipped: true,
        message: "Agent runtime cron disabled — skipped",
        enqueuedSeed: false,
        outboxPublished: 0,
        worker: {
          processed: 0,
          skipped: true,
          message: "disabled",
          results: [],
        },
      };
    }
  }

  let enqueuedSeed = false;
  if (input?.seedAnalytics !== false) {
    const tickNow = input?.now ?? new Date();
    const day = tickNow.toISOString().slice(0, 10);
    const seed = enqueueRuntimeJob(
      {
        agentKey: "growth-analytics",
        jobType: "growth.analytics_cycle",
        payload: { windowDay: day },
        idempotencyKey: `growth-analytics:${day}`,
        // Align notBefore with heartbeat `now` so forced/synthetic ticks can claim.
        notBefore: tickNow.toISOString(),
        actor: "system:heartbeat",
      },
      store,
    );
    enqueuedSeed = seed.ok && !seed.duplicate;
  }

  const outbox = drainRuntimeOutbox({ store });
  const worker = await processRuntimeWorkerTick({
    force: force || agentRuntimeFlagsConfig.isLiveExecutionEnabled(),
    store,
    now: input?.now,
  });

  store.appendAudit({
    action: "runtime.heartbeat",
    actor: "system:heartbeat",
    detail: {
      enqueuedSeed,
      outboxPublished: outbox.published,
      processed: worker.processed,
    },
  });

  return {
    ok: true,
    skipped: false,
    message: "Heartbeat completed",
    enqueuedSeed,
    outboxPublished: outbox.published,
    worker,
  };
}
