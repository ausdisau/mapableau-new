/**
 * Pure synthetic end-to-end loop for tests — no Prisma / network.
 */

import {
  assertTransitionGrowthContent,
  computeContentApprovalHash,
  canTransitionGrowthContent,
  editingInvalidatesApproval,
  approvalMatchesPayload,
} from "@/lib/growth/content/state-machine";
import { validateGrowthContentText } from "@/lib/growth/privacy/guards";
import { createSyntheticMarketingProvider } from "@/lib/growth/providers/synthetic-adapter";
import type { GrowthContentPayload } from "@/lib/growth/providers/types";

export type SyntheticLoopResult = {
  ok: boolean;
  steps: string[];
  errors: string[];
  approvalHash?: string;
  scheduleDryRun?: boolean;
};

export async function runSyntheticGrowthLoop(): Promise<SyntheticLoopResult> {
  const steps: string[] = [];
  const errors: string[] = [];
  const provider = createSyntheticMarketingProvider();

  const brands = await provider.discoverBrands();
  steps.push(`discovered_brands:${brands.length}`);
  const connected = brands.find((b) => b.connected);
  if (!connected) {
    errors.push("No connected synthetic brand");
    return { ok: false, steps, errors };
  }

  const channels = await provider.discoverChannels(connected.externalBrandId);
  steps.push(`channels:${channels.filter((c) => c.connected).length}`);

  const caps = await provider.listMetricCapabilities(connected.externalBrandId);
  const unsupported = caps.find((c) => !c.supported);
  if (!unsupported) errors.push("Expected unsupported fabricated metric");
  else steps.push(`unsupported_metric:${unsupported.metricKey}`);

  const window = {
    startUtc: new Date("2026-11-30T00:00:00.000Z").toISOString(),
    endUtc: new Date("2026-12-01T00:00:00.000Z").toISOString(),
  };
  const metrics = await provider.fetchAggregateMetrics({
    brandExternalId: connected.externalBrandId,
    metricKeys: ["impressions", "fabricated_engagement"],
    window,
  });
  const impressions = metrics.find((m) => m.metricKey === "impressions");
  const fabricated = metrics.find((m) => m.metricKey === "fabricated_engagement");
  if (impressions?.provenance !== "synthetic") {
    errors.push("Impressions should be synthetic");
  } else steps.push("impressions_synthetic");
  if (fabricated?.provenance !== "unsupported") {
    errors.push("Fabricated engagement must be unsupported");
  } else steps.push("fabricated_blocked");

  const payload: GrowthContentPayload = {
    text: "MapAble helps people explore accessibility information across Australia. Draft for editorial review.",
    mediaUrls: [],
    altTexts: ["MapAble wordmark"],
    brandExternalId: connected.externalBrandId,
    networks: ["instagram", "linkedin"],
    timezone: "Australia/Sydney",
    scheduledAtUtc: "2026-12-08T01:00:00.000Z",
  };

  const privacy = validateGrowthContentText(payload.text);
  if (!privacy.ok) {
    errors.push(privacy.message);
    return { ok: false, steps, errors };
  }
  steps.push("privacy_ok");

  if (!canTransitionGrowthContent("draft", "reviewed")) {
    errors.push("draft→reviewed missing");
  }
  assertTransitionGrowthContent("draft", "reviewed");
  assertTransitionGrowthContent("reviewed", "approved");
  steps.push("state_machine_ok");

  const approvalHash = computeContentApprovalHash(payload);
  const binding = {
    contentHash: approvalHash,
    brandExternalId: payload.brandExternalId,
    networks: [...payload.networks],
    scheduledAtUtc: payload.scheduledAtUtc ?? null,
    mediaUrls: [],
  };
  if (!approvalMatchesPayload(binding, payload)) {
    errors.push("Approval binding mismatch");
  } else steps.push("approval_bound");

  const edited = { ...payload, text: payload.text + " edited" };
  if (
    !editingInvalidatesApproval(
      approvalHash,
      computeContentApprovalHash(edited),
    )
  ) {
    errors.push("Edit should invalidate approval");
  } else steps.push("edit_invalidates");

  const schedule = await provider.scheduleApprovedContent(payload, {
    approvalHash,
    authorisedMutation: false,
    dryRun: true,
  });
  if (!schedule.ok || !schedule.dryRun) {
    errors.push("Schedule must dry-run successfully");
  } else steps.push("schedule_dry_run");

  const sensitive = validateGrowthContentText(
    "Share this participant care plan and NDIS funding package publicly",
  );
  if (sensitive.ok) errors.push("Sensitive payload should be rejected");
  else steps.push("sensitive_rejected");

  return {
    ok: errors.length === 0,
    steps,
    errors,
    approvalHash,
    scheduleDryRun: schedule.dryRun,
  };
}
