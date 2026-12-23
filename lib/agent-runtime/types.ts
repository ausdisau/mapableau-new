import { z } from "zod";

export const runtimeAgentKindSchema = z.enum([
  "growth_analytics",
  "content",
  "evolution_seo",
]);
export type RuntimeAgentKind = z.infer<typeof runtimeAgentKindSchema>;

export const runtimeLifecycleStateSchema = z.enum([
  "dormant",
  "activating",
  "running",
  "waiting",
  "paused",
  "failed",
  "cancelled",
]);
export type RuntimeLifecycleState = z.infer<typeof runtimeLifecycleStateSchema>;

export const runtimeJobStatusSchema = z.enum([
  "pending",
  "leased",
  "running",
  "succeeded",
  "failed",
  "cancelled",
]);
export type RuntimeJobStatus = z.infer<typeof runtimeJobStatusSchema>;

export const runtimeScheduleRequestStatusSchema = z.enum([
  "pending",
  "approved",
  "rejected",
]);
export type RuntimeScheduleRequestStatus = z.infer<
  typeof runtimeScheduleRequestStatusSchema
>;

export const highImpactActionSchema = z.enum([
  "public_content_publish",
  "production_code_deploy",
  "ad_spend",
  "mutate_scheduler_permissions",
  "mutate_protected_objective",
  "mutate_execution_limits",
  "mutate_governance_policy",
]);
export type HighImpactAction = z.infer<typeof highImpactActionSchema>;

export type RuntimeAgentManifest = {
  key: string;
  kind: RuntimeAgentKind;
  displayName: string;
  description: string;
  allowedDelegateTargets: RuntimeAgentKind[];
  maxActivationsPerDay: number;
  tokenBudget: number;
};

export type RuntimeObjectiveRecord = {
  id: string;
  agentKey: string;
  title: string;
  statement: string;
  protected: boolean;
  approved: boolean;
  createdAt: string;
};

export type RuntimeJobRecord = {
  id: string;
  agentKey: string;
  jobType: string;
  status: RuntimeJobStatus;
  payload: Record<string, unknown>;
  idempotencyKey: string;
  notBefore: string;
  parentJobId: string | null;
  delegationDepth: number;
  delegationPath: string[];
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
};

export type RuntimeLeaseRecord = {
  id: string;
  jobId: string;
  owner: string;
  expiresAt: string;
  heartbeatAt: string;
};

export type RuntimeScheduleRequestRecord = {
  id: string;
  agentKey: string;
  requestedAt: string;
  runAt: string;
  reason: string;
  status: RuntimeScheduleRequestStatus;
  approvedByUserId: string | null;
  jobType: string;
  payload: Record<string, unknown>;
};

export type RuntimeMemoryRecord = {
  id: string;
  agentKey: string;
  key: string;
  value: string;
  untrusted: boolean;
  createdAt: string;
};

export type RuntimeReflectionRecord = {
  id: string;
  agentKey: string;
  jobId: string | null;
  content: string;
  untrusted: boolean;
  createdAt: string;
};

export type RuntimeAuditRecord = {
  id: string;
  action: string;
  actor: string;
  agentKey: string | null;
  jobId: string | null;
  detail: Record<string, unknown>;
  createdAt: string;
};

export type RuntimeBudgetLedgerRecord = {
  id: string;
  agentKey: string | null;
  tokens: number;
  reason: string;
  createdAt: string;
};

export type RuntimeOutboxRecord = {
  id: string;
  eventType: string;
  payload: Record<string, unknown>;
  publishedAt: string | null;
  createdAt: string;
};
