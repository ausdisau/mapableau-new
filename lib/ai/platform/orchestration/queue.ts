import { randomUUID } from "node:crypto";

import { agentRuntimeFlagsConfig } from "@/lib/ai/platform/orchestration/config/flags";
import { authoriseAgentAction } from "@/lib/ai/platform/orchestration/governance";
import { requireRuntimeAgent } from "@/lib/ai/platform/orchestration/registry";
import {
  getAgentRuntimeStore,
  type AgentRuntimeStore,
} from "@/lib/ai/platform/orchestration/store";
import type {
  RuntimeJobRecord,
  RuntimeLeaseRecord,
} from "@/lib/ai/platform/orchestration/types";

export type EnqueueJobInput = {
  agentKey: string;
  jobType: string;
  payload?: Record<string, unknown>;
  idempotencyKey: string;
  notBefore?: string;
  parentJobId?: string | null;
  delegationDepth?: number;
  delegationPath?: string[];
  actor?: string;
};

export function enqueueRuntimeJob(
  input: EnqueueJobInput,
  store: AgentRuntimeStore = getAgentRuntimeStore(),
): { ok: true; job: RuntimeJobRecord; duplicate: boolean } | { ok: false; error: string } {
  if (store.emergencyPaused || agentRuntimeFlagsConfig.isEmergencyPaused()) {
    return { ok: false, error: "Emergency pause active" };
  }

  const auth = authoriseAgentAction({
    actor: input.actor?.startsWith("human:") ? "human_admin" : "agent",
    action: "enqueue_job",
  });
  if (!auth.allowed) return { ok: false, error: auth.message };

  try {
    requireRuntimeAgent(input.agentKey);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Unknown agent",
    };
  }

  const existing = store.jobs.find(
    (j) => j.idempotencyKey === input.idempotencyKey,
  );
  if (existing) {
    return { ok: true, job: existing, duplicate: true };
  }

  const now = new Date().toISOString();
  const job: RuntimeJobRecord = {
    id: randomUUID(),
    agentKey: input.agentKey,
    jobType: input.jobType,
    status: "pending",
    payload: input.payload ?? {},
    idempotencyKey: input.idempotencyKey,
    notBefore: input.notBefore ?? now,
    parentJobId: input.parentJobId ?? null,
    delegationDepth: input.delegationDepth ?? 0,
    delegationPath: input.delegationPath ?? [input.agentKey],
    errorMessage: null,
    createdAt: now,
    updatedAt: now,
  };
  store.jobs.push(job);
  store.outbox.push({
    id: randomUUID(),
    eventType: "runtime.job.enqueued",
    payload: { jobId: job.id, agentKey: job.agentKey, jobType: job.jobType },
    publishedAt: null,
    createdAt: now,
  });
  store.appendAudit({
    action: "runtime.job.enqueued",
    actor: input.actor ?? "system",
    agentKey: job.agentKey,
    jobId: job.id,
    detail: { idempotencyKey: job.idempotencyKey, duplicate: false },
  });
  return { ok: true, job, duplicate: false };
}

export function claimNextRuntimeJob(input: {
  owner: string;
  now?: Date;
  leaseTtlMs?: number;
  store?: AgentRuntimeStore;
}): { job: RuntimeJobRecord; lease: RuntimeLeaseRecord } | null {
  const store = input.store ?? getAgentRuntimeStore();
  if (store.emergencyPaused || agentRuntimeFlagsConfig.isEmergencyPaused()) {
    return null;
  }
  if (!agentRuntimeFlagsConfig.isEnabled() && !input.store) {
    // Allow explicit store injection in tests even when flags are off.
  }

  const now = input.now ?? new Date();
  const ttl = input.leaseTtlMs ?? agentRuntimeFlagsConfig.getLeaseTtlMs();

  // Reclaim expired leases
  for (const lease of store.leases) {
    if (new Date(lease.expiresAt).getTime() <= now.getTime()) {
      const job = store.jobs.find((j) => j.id === lease.jobId);
      if (job && (job.status === "leased" || job.status === "running")) {
        job.status = "pending";
        job.updatedAt = now.toISOString();
      }
    }
  }
  store.leases = store.leases.filter(
    (l) => new Date(l.expiresAt).getTime() > now.getTime(),
  );

  const candidate = store.jobs.find(
    (j) =>
      j.status === "pending" &&
      new Date(j.notBefore).getTime() <= now.getTime(),
  );
  if (!candidate) return null;

  candidate.status = "leased";
  candidate.updatedAt = now.toISOString();
  const lease: RuntimeLeaseRecord = {
    id: randomUUID(),
    jobId: candidate.id,
    owner: input.owner,
    expiresAt: new Date(now.getTime() + ttl).toISOString(),
    heartbeatAt: now.toISOString(),
  };
  store.leases.push(lease);
  return { job: candidate, lease };
}

export function renewRuntimeLease(input: {
  leaseId: string;
  owner: string;
  now?: Date;
  leaseTtlMs?: number;
  store?: AgentRuntimeStore;
}): boolean {
  const store = input.store ?? getAgentRuntimeStore();
  const lease = store.leases.find((l) => l.id === input.leaseId);
  if (!lease || lease.owner !== input.owner) return false;
  const now = input.now ?? new Date();
  const ttl = input.leaseTtlMs ?? agentRuntimeFlagsConfig.getLeaseTtlMs();
  lease.heartbeatAt = now.toISOString();
  lease.expiresAt = new Date(now.getTime() + ttl).toISOString();
  return true;
}

export function completeRuntimeJob(input: {
  jobId: string;
  status: "succeeded" | "failed" | "cancelled";
  errorMessage?: string;
  store?: AgentRuntimeStore;
}): void {
  const store = input.store ?? getAgentRuntimeStore();
  const job = store.jobs.find((j) => j.id === input.jobId);
  if (!job) return;
  job.status = input.status;
  job.errorMessage = input.errorMessage ?? null;
  job.updatedAt = new Date().toISOString();
  store.leases = store.leases.filter((l) => l.jobId !== input.jobId);
  store.appendAudit({
    action: `runtime.job.${input.status}`,
    actor: "system",
    agentKey: job.agentKey,
    jobId: job.id,
    detail: { errorMessage: input.errorMessage },
  });
}

export function cancelRuntimeJob(input: {
  jobId: string;
  actor: string;
  store?: AgentRuntimeStore;
}): boolean {
  const store = input.store ?? getAgentRuntimeStore();
  const job = store.jobs.find((j) => j.id === input.jobId);
  if (!job) return false;
  if (job.status === "succeeded" || job.status === "cancelled") return false;
  completeRuntimeJob({
    jobId: job.id,
    status: "cancelled",
    store,
  });
  store.appendAudit({
    action: "runtime.job.cancel_requested",
    actor: input.actor,
    agentKey: job.agentKey,
    jobId: job.id,
  });
  return true;
}
