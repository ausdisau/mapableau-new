import { randomUUID } from "node:crypto";

import {
  assertAgentCannotSelfApproveSchedule,
  authoriseAgentAction,
} from "@/lib/ai/platform/orchestration/governance";
import { enqueueRuntimeJob } from "@/lib/ai/platform/orchestration/queue";
import { requireRuntimeAgent } from "@/lib/ai/platform/orchestration/registry";
import {
  getAgentRuntimeStore,
  type AgentRuntimeStore,
} from "@/lib/ai/platform/orchestration/store";
import type { RuntimeScheduleRequestRecord } from "@/lib/ai/platform/orchestration/types";

export function requestFutureActivation(input: {
  agentKey: string;
  runAt: string;
  reason: string;
  jobType: string;
  payload?: Record<string, unknown>;
  actor: string;
  store?: AgentRuntimeStore;
}):
  | { ok: true; request: RuntimeScheduleRequestRecord }
  | { ok: false; error: string } {
  const store = input.store ?? getAgentRuntimeStore();
  const auth = authoriseAgentAction({
    actor: input.actor.startsWith("human:") ? "human_admin" : "agent",
    action: "request_schedule",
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

  const request: RuntimeScheduleRequestRecord = {
    id: randomUUID(),
    agentKey: input.agentKey,
    requestedAt: new Date().toISOString(),
    runAt: input.runAt,
    reason: input.reason,
    status: "pending",
    approvedByUserId: null,
    jobType: input.jobType,
    payload: input.payload ?? {},
  };
  store.scheduleRequests.push(request);
  store.appendAudit({
    action: "runtime.schedule_request.created",
    actor: input.actor,
    agentKey: input.agentKey,
    detail: { requestId: request.id, runAt: request.runAt },
  });
  return { ok: true, request };
}

export function decideScheduleRequest(input: {
  requestId: string;
  decision: "approved" | "rejected";
  actor: string;
  store?: AgentRuntimeStore;
}):
  | { ok: true; request: RuntimeScheduleRequestRecord }
  | { ok: false; error: string } {
  const store = input.store ?? getAgentRuntimeStore();
  const request = store.scheduleRequests.find((r) => r.id === input.requestId);
  if (!request) return { ok: false, error: "Schedule request not found" };
  if (request.status !== "pending") {
    return { ok: false, error: `Request already ${request.status}` };
  }

  const self = assertAgentCannotSelfApproveSchedule(
    `agent:${request.agentKey}`,
    input.actor,
  );
  if (!self.allowed) return { ok: false, error: self.message };

  if (!input.actor.startsWith("human:")) {
    return {
      ok: false,
      error: "Only human admins may approve or reject schedule requests",
    };
  }

  request.status = input.decision;
  request.approvedByUserId =
    input.decision === "approved" ? input.actor.slice("human:".length) : null;

  if (input.decision === "approved") {
    enqueueRuntimeJob(
      {
        agentKey: request.agentKey,
        jobType: request.jobType,
        payload: request.payload,
        idempotencyKey: `schedule:${request.id}`,
        notBefore: request.runAt,
        actor: input.actor,
      },
      store,
    );
  }

  store.appendAudit({
    action: `runtime.schedule_request.${input.decision}`,
    actor: input.actor,
    agentKey: request.agentKey,
    detail: { requestId: request.id },
  });

  return { ok: true, request };
}
