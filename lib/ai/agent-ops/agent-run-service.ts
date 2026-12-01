import type {
  AgentRunType,
  AgentRiskTier,
  AgentRunStatus,
  Prisma,
} from "@prisma/client";

import { createAuditEvent } from "@/lib/audit/audit-event-service";
import { platformPatternsConfig } from "@/lib/config/platform-patterns";
import { prisma } from "@/lib/prisma";

export type CreateAgentRunInput = {
  agentType: AgentRunType;
  participantId?: string;
  careRequestId?: string;
  matchRunId?: string;
  aiMatchRunId?: string;
  billingInvoiceId?: string;
  auditEventId?: string;
  inputSummary?: Record<string, unknown>;
  outputSummary?: Record<string, unknown>;
  toolsCalled?: string[];
  guardrailsTriggered?: string[];
  riskTier?: AgentRiskTier;
  humanReviewRequired?: boolean;
  participantConfirmationRequired?: boolean;
  actorUserId?: string;
};

export async function createAgentRun(input: CreateAgentRunInput) {
  if (!platformPatternsConfig.agentRunPersistenceEnabled) {
    return { id: null, skipped: true };
  }

  const run = await prisma.agentRun.create({
    data: {
      agentType: input.agentType,
      status: "completed",
      riskTier: input.riskTier ?? "low",
      humanReviewRequired: input.humanReviewRequired ?? false,
      participantConfirmationRequired:
        input.participantConfirmationRequired ?? false,
      inputSummary: (input.inputSummary ?? undefined) as Prisma.InputJsonValue | undefined,
      outputSummary: (input.outputSummary ?? undefined) as Prisma.InputJsonValue | undefined,
      toolsCalled: input.toolsCalled ?? [],
      guardrailsTriggered: input.guardrailsTriggered ?? [],
      participantId: input.participantId,
      careRequestId: input.careRequestId,
      matchRunId: input.matchRunId,
      aiMatchRunId: input.aiMatchRunId,
      billingInvoiceId: input.billingInvoiceId,
      auditEventId: input.auditEventId,
    },
  });

  if (input.actorUserId && !input.auditEventId) {
    await createAuditEvent({
      actorUserId: input.actorUserId,
      action: "agent_run.completed",
      entityType: "AgentRun",
      entityId: run.id,
      participantId: input.participantId,
      metadata: {
        agentType: input.agentType,
        riskTier: run.riskTier,
        humanReviewRequired: run.humanReviewRequired,
      },
    });
  }

  return run;
}

export async function markAgentRunReviewed(
  agentRunId: string,
  reviewedById: string
) {
  return prisma.agentRun.update({
    where: { id: agentRunId },
    data: {
      status: "reviewed",
      reviewedById,
      reviewedAt: new Date(),
      humanReviewRequired: false,
    },
  });
}

export async function assertAgentRunAllowsAction(params: {
  careRequestId?: string;
  matchRunId?: string;
}) {
  if (!platformPatternsConfig.agentRunPersistenceEnabled) return;

  const orClauses: { careRequestId?: string; matchRunId?: string }[] = [];
  if (params.careRequestId) orClauses.push({ careRequestId: params.careRequestId });
  if (params.matchRunId) orClauses.push({ matchRunId: params.matchRunId });
  if (orClauses.length === 0) return;

  const blocking = await prisma.agentRun.findFirst({
    where: {
      OR: orClauses,
      status: { in: ["started", "completed", "blocked"] },
      humanReviewRequired: true,
    },
  });

  if (blocking) {
    throw new Error("AGENT_REVIEW_REQUIRED");
  }
}

export async function listAgentRunsForAdmin(filters?: {
  status?: AgentRunStatus;
  agentType?: AgentRunType;
}) {
  return prisma.agentRun.findMany({
    where: {
      ...(filters?.status ? { status: filters.status } : {}),
      ...(filters?.agentType ? { agentType: filters.agentType } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}

/** AD One durable async lifecycle states (no participant FK required). */
export const ORCHESTRATION_AGENT_RUN_STATUSES = [
  "queued",
  "leased",
  "waiting",
  "completed",
  "failed",
  "cancelled",
] as const satisfies readonly AgentRunStatus[];

export type OrchestrationAgentRunStatus =
  (typeof ORCHESTRATION_AGENT_RUN_STATUSES)[number];

const ORCHESTRATION_TRANSITIONS: Record<
  OrchestrationAgentRunStatus,
  OrchestrationAgentRunStatus[]
> = {
  queued: ["leased", "cancelled", "failed"],
  leased: ["waiting", "completed", "failed", "cancelled"],
  waiting: ["queued", "leased", "completed", "failed", "cancelled"],
  completed: [],
  failed: [],
  cancelled: [],
};

export function canTransitionOrchestrationAgentRun(
  from: AgentRunStatus,
  to: AgentRunStatus,
): boolean {
  if (
    !(ORCHESTRATION_AGENT_RUN_STATUSES as readonly string[]).includes(from) ||
    !(ORCHESTRATION_AGENT_RUN_STATUSES as readonly string[]).includes(to)
  ) {
    return false;
  }
  return ORCHESTRATION_TRANSITIONS[from as OrchestrationAgentRunStatus].includes(
    to as OrchestrationAgentRunStatus,
  );
}

/**
 * Create an orchestration AgentRun without participant/care FKs.
 * Persistence remains gated by AGENT_RUN_PERSISTENCE_ENABLED.
 */
export async function createOrchestrationAgentRun(input: {
  inputSummary?: Record<string, unknown>;
  outputSummary?: Record<string, unknown>;
  status?: OrchestrationAgentRunStatus;
  humanReviewRequired?: boolean;
  riskTier?: AgentRiskTier;
  actorUserId?: string;
}) {
  if (!platformPatternsConfig.agentRunPersistenceEnabled) {
    return { id: null, skipped: true as const };
  }

  const status = input.status ?? "queued";
  const run = await prisma.agentRun.create({
    data: {
      agentType: "orchestration",
      status,
      riskTier: input.riskTier ?? "low",
      humanReviewRequired: input.humanReviewRequired ?? true,
      participantConfirmationRequired: false,
      inputSummary: (input.inputSummary ?? undefined) as
        | Prisma.InputJsonValue
        | undefined,
      outputSummary: (input.outputSummary ?? undefined) as
        | Prisma.InputJsonValue
        | undefined,
      toolsCalled: [],
      guardrailsTriggered: [],
      // Omit care/participant FKs — orchestration runs are non-care purpose-domain.
    },
  });

  if (input.actorUserId) {
    await createAuditEvent({
      actorUserId: input.actorUserId,
      action: "agent_run.orchestration_queued",
      entityType: "AgentRun",
      entityId: run.id,
      metadata: {
        agentType: "orchestration",
        status,
      },
    });
  }

  return run;
}

export async function transitionOrchestrationAgentRun(input: {
  agentRunId: string;
  to: OrchestrationAgentRunStatus;
  outputSummary?: Record<string, unknown>;
}) {
  const existing = await prisma.agentRun.findUnique({
    where: { id: input.agentRunId },
  });
  if (!existing || existing.agentType !== "orchestration") {
    throw new Error("ORCHESTRATION_RUN_NOT_FOUND");
  }
  if (!canTransitionOrchestrationAgentRun(existing.status, input.to)) {
    throw new Error(
      `ORCHESTRATION_INVALID_TRANSITION:${existing.status}->${input.to}`,
    );
  }
  return prisma.agentRun.update({
    where: { id: input.agentRunId },
    data: {
      status: input.to,
      outputSummary: (input.outputSummary ?? undefined) as
        | Prisma.InputJsonValue
        | undefined,
    },
  });
}
