import { z } from "zod";

/** Provenance for metric and planner data — never upgrade synthetic to live. */
export const growthDataProvenanceSchema = z.enum([
  "missing",
  "stale",
  "unsupported",
  "partial",
  "verified_live",
  "synthetic",
]);
export type GrowthDataProvenance = z.infer<typeof growthDataProvenanceSchema>;

export const growthChannelNetworkSchema = z.enum([
  "facebook",
  "instagram",
  "twitter",
  "linkedin",
  "tiktok",
  "pinterest",
  "youtube",
  "gmb",
  "threads",
  "bluesky",
  "other",
]);
export type GrowthChannelNetwork = z.infer<typeof growthChannelNetworkSchema>;

export const growthBrandSchema = z.object({
  externalBrandId: z.string().min(1),
  name: z.string().min(1),
  timezone: z.string().default("Australia/Sydney"),
  connected: z.boolean(),
  provenance: growthDataProvenanceSchema,
});
export type GrowthBrandDto = z.infer<typeof growthBrandSchema>;

export const growthChannelSchema = z.object({
  externalChannelId: z.string().min(1),
  brandExternalId: z.string().min(1),
  network: growthChannelNetworkSchema,
  displayName: z.string().min(1),
  connected: z.boolean(),
  provenance: growthDataProvenanceSchema,
});
export type GrowthChannelDto = z.infer<typeof growthChannelSchema>;

export const growthMetricCapabilitySchema = z.object({
  metricKey: z.string().min(1),
  label: z.string().min(1),
  network: growthChannelNetworkSchema.optional(),
  supported: z.boolean(),
  unit: z.string().optional(),
  notes: z.string().optional(),
});
export type GrowthMetricCapability = z.infer<
  typeof growthMetricCapabilitySchema
>;

export const growthMetricWindowSchema = z.object({
  startUtc: z.string().datetime(),
  endUtc: z.string().datetime(),
});
export type GrowthMetricWindow = z.infer<typeof growthMetricWindowSchema>;

export const growthAggregateMetricSchema = z.object({
  brandExternalId: z.string().min(1),
  channelExternalId: z.string().nullable(),
  metricKey: z.string().min(1),
  value: z.number().nullable(),
  unit: z.string().optional(),
  window: growthMetricWindowSchema,
  provenance: growthDataProvenanceSchema,
  asOfUtc: z.string().datetime(),
  reason: z.string().optional(),
});
export type GrowthAggregateMetric = z.infer<typeof growthAggregateMetricSchema>;

export const growthPlannerItemSchema = z.object({
  externalPostId: z.string().min(1),
  brandExternalId: z.string().min(1),
  networks: z.array(growthChannelNetworkSchema),
  textPreview: z.string(),
  scheduledAtUtc: z.string().datetime().nullable(),
  status: z.string(),
  provenance: growthDataProvenanceSchema,
});
export type GrowthPlannerItem = z.infer<typeof growthPlannerItemSchema>;

export const growthContentPayloadSchema = z.object({
  text: z.string().min(1).max(5000),
  mediaUrls: z.array(z.string().url()).max(10).default([]),
  altTexts: z.array(z.string().max(500)).default([]),
  brandExternalId: z.string().min(1),
  networks: z.array(growthChannelNetworkSchema).min(1),
  scheduledAtUtc: z.string().datetime().optional(),
  timezone: z.string().default("Australia/Sydney"),
});
export type GrowthContentPayload = z.infer<typeof growthContentPayloadSchema>;

export const growthScheduleResultSchema = z.object({
  ok: z.boolean(),
  dryRun: z.boolean(),
  externalPostId: z.string().optional(),
  status: z.string(),
  message: z.string(),
  provenance: growthDataProvenanceSchema,
});
export type GrowthScheduleResult = z.infer<typeof growthScheduleResultSchema>;

export const growthReconcileResultSchema = z.object({
  externalPostId: z.string(),
  remoteStatus: z.string(),
  provenance: growthDataProvenanceSchema,
  ambiguous: z.boolean().default(false),
  message: z.string().optional(),
});
export type GrowthReconcileResult = z.infer<typeof growthReconcileResultSchema>;

export type ScheduleApprovedOptions = {
  approvalHash: string;
  authorisedMutation?: boolean;
  dryRun?: boolean;
};

/**
 * Supplier-neutral marketing provider interface.
 * Metricool REST and MCP must remain distinct adapters.
 */
export interface MarketingProvider {
  readonly providerId: "synthetic" | "metricool_rest" | "metricool_mcp";
  discoverBrands(): Promise<GrowthBrandDto[]>;
  discoverChannels(brandExternalId: string): Promise<GrowthChannelDto[]>;
  listMetricCapabilities(
    brandExternalId: string,
  ): Promise<GrowthMetricCapability[]>;
  fetchAggregateMetrics(input: {
    brandExternalId: string;
    channelExternalId?: string | null;
    metricKeys: string[];
    window: GrowthMetricWindow;
  }): Promise<GrowthAggregateMetric[]>;
  readPlanner(input: {
    brandExternalId: string;
    fromUtc: string;
    toUtc: string;
  }): Promise<GrowthPlannerItem[]>;
  submitDraftForReview(
    payload: GrowthContentPayload,
  ): Promise<GrowthScheduleResult>;
  scheduleApprovedContent(
    payload: GrowthContentPayload,
    options: ScheduleApprovedOptions,
  ): Promise<GrowthScheduleResult>;
  reconcileExternalPost(input: {
    brandExternalId: string;
    externalPostId: string;
  }): Promise<GrowthReconcileResult>;
}
