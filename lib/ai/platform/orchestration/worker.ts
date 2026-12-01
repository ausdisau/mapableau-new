import { runContentAgent } from "@/lib/ai/platform/orchestration/agents/content-agent";
import { runGrowthAnalyticsAgent } from "@/lib/ai/platform/orchestration/agents/growth-analytics";
import { agentRuntimeFlagsConfig } from "@/lib/ai/platform/orchestration/config/flags";
import {
  claimNextRuntimeJob,
  completeRuntimeJob,
  renewRuntimeLease,
} from "@/lib/ai/platform/orchestration/queue";
import {
  getAgentRuntimeStore,
  type AgentRuntimeStore,
} from "@/lib/ai/platform/orchestration/store";

export type WorkerTickResult = {
  processed: number;
  skipped: boolean;
  message: string;
  results: Array<{ jobId: string; agentKey: string; ok: boolean; message: string }>;
};

export async function processRuntimeWorkerTick(input?: {
  owner?: string;
  maxJobs?: number;
  force?: boolean;
  store?: AgentRuntimeStore;
  now?: Date;
}): Promise<WorkerTickResult> {
  const store = input?.store ?? getAgentRuntimeStore();
  const force = input?.force === true;

  if (store.emergencyPaused || agentRuntimeFlagsConfig.isEmergencyPaused()) {
    return {
      processed: 0,
      skipped: true,
      message: "Emergency pause — worker skipped",
      results: [],
    };
  }

  if (!force && !agentRuntimeFlagsConfig.isEnabled()) {
    return {
      processed: 0,
      skipped: true,
      message: "Agent runtime disabled — skipped",
      results: [],
    };
  }

  if (!force && !agentRuntimeFlagsConfig.isLiveExecutionEnabled()) {
    return {
      processed: 0,
      skipped: true,
      message: "Live execution disabled — skipped",
      results: [],
    };
  }

  const owner = input?.owner ?? `worker-${process.pid}`;
  const maxJobs = input?.maxJobs ?? 5;
  const results: WorkerTickResult["results"] = [];
  let processed = 0;

  for (let i = 0; i < maxJobs; i += 1) {
    const claimed = claimNextRuntimeJob({
      owner,
      now: input?.now,
      store,
    });
    if (!claimed) break;

    claimed.job.status = "running";
    renewRuntimeLease({ leaseId: claimed.lease.id, owner, store });

    try {
      if (claimed.job.agentKey === "growth-analytics") {
        const outcome = await runGrowthAnalyticsAgent({
          job: claimed.job,
          store,
        });
        completeRuntimeJob({
          jobId: claimed.job.id,
          status: outcome.ok ? "succeeded" : "failed",
          errorMessage: outcome.ok ? undefined : outcome.errors.join("; "),
          store,
        });
        results.push({
          jobId: claimed.job.id,
          agentKey: claimed.job.agentKey,
          ok: outcome.ok,
          message: outcome.ok
            ? outcome.steps.join(",")
            : outcome.errors.join("; "),
        });
      } else if (claimed.job.agentKey === "content") {
        const outcome = await runContentAgent({ job: claimed.job, store });
        completeRuntimeJob({
          jobId: claimed.job.id,
          status: outcome.ok ? "succeeded" : "failed",
          errorMessage: outcome.ok ? undefined : outcome.message,
          store,
        });
        results.push({
          jobId: claimed.job.id,
          agentKey: claimed.job.agentKey,
          ok: outcome.ok,
          message: outcome.message,
        });
      } else if (claimed.job.jobType === "growth.evaluate_outcome") {
        completeRuntimeJob({
          jobId: claimed.job.id,
          status: "succeeded",
          store,
        });
        results.push({
          jobId: claimed.job.id,
          agentKey: claimed.job.agentKey,
          ok: true,
          message: "Outcome evaluation recorded (synthetic)",
        });
      } else {
        completeRuntimeJob({
          jobId: claimed.job.id,
          status: "failed",
          errorMessage: `Unsupported agent/job: ${claimed.job.agentKey}/${claimed.job.jobType}`,
          store,
        });
        results.push({
          jobId: claimed.job.id,
          agentKey: claimed.job.agentKey,
          ok: false,
          message: "Unsupported job",
        });
      }
      processed += 1;
    } catch (err) {
      completeRuntimeJob({
        jobId: claimed.job.id,
        status: "failed",
        errorMessage: err instanceof Error ? err.message : "Worker error",
        store,
      });
      results.push({
        jobId: claimed.job.id,
        agentKey: claimed.job.agentKey,
        ok: false,
        message: err instanceof Error ? err.message : "Worker error",
      });
      processed += 1;
    }
  }

  return {
    processed,
    skipped: false,
    message: processed === 0 ? "No claimable jobs" : `Processed ${processed} jobs`,
    results,
  };
}
