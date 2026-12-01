import { randomUUID } from "node:crypto";

import type {
  RuntimeAuditRecord,
  RuntimeBudgetLedgerRecord,
  RuntimeJobRecord,
  RuntimeLeaseRecord,
  RuntimeMemoryRecord,
  RuntimeObjectiveRecord,
  RuntimeOutboxRecord,
  RuntimeReflectionRecord,
  RuntimeScheduleRequestRecord,
} from "@/lib/ai/platform/orchestration/types";

/**
 * In-memory durable store for v0.1 tests and dry-run.
 * Prisma persistence is layered in persist.ts when DATABASE_URL is available.
 */
export class AgentRuntimeStore {
  objectives: RuntimeObjectiveRecord[] = [];
  jobs: RuntimeJobRecord[] = [];
  leases: RuntimeLeaseRecord[] = [];
  scheduleRequests: RuntimeScheduleRequestRecord[] = [];
  memories: RuntimeMemoryRecord[] = [];
  reflections: RuntimeReflectionRecord[] = [];
  audits: RuntimeAuditRecord[] = [];
  budgets: RuntimeBudgetLedgerRecord[] = [];
  outbox: RuntimeOutboxRecord[] = [];
  agentStates = new Map<string, string>();
  emergencyPaused = false;
  activationCounts = new Map<string, number>();

  reset(): void {
    this.objectives = [];
    this.jobs = [];
    this.leases = [];
    this.scheduleRequests = [];
    this.memories = [];
    this.reflections = [];
    this.audits = [];
    this.budgets = [];
    this.outbox = [];
    this.agentStates.clear();
    this.emergencyPaused = false;
    this.activationCounts.clear();
  }

  appendAudit(input: {
    action: string;
    actor: string;
    agentKey?: string | null;
    jobId?: string | null;
    detail?: Record<string, unknown>;
  }): RuntimeAuditRecord {
    const row: RuntimeAuditRecord = {
      id: randomUUID(),
      action: input.action,
      actor: input.actor,
      agentKey: input.agentKey ?? null,
      jobId: input.jobId ?? null,
      detail: input.detail ?? {},
      createdAt: new Date().toISOString(),
    };
    this.audits.unshift(row);
    return row;
  }

  totalTokens(agentKey?: string | null): number {
    return this.budgets
      .filter((b) => (agentKey ? b.agentKey === agentKey : true))
      .reduce((sum, b) => sum + b.tokens, 0);
  }
}

let singleton: AgentRuntimeStore | null = null;

export function getAgentRuntimeStore(): AgentRuntimeStore {
  if (!singleton) singleton = new AgentRuntimeStore();
  return singleton;
}

export function resetAgentRuntimeStoreForTests(): void {
  getAgentRuntimeStore().reset();
}
