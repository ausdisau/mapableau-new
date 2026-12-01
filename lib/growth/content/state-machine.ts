import { createHash } from "node:crypto";

import type { GrowthContentPayload } from "@/lib/growth/providers/types";

export const GROWTH_CONTENT_STATES = [
  "draft",
  "reviewed",
  "approved",
  "queued",
  "provider_confirmed_scheduled",
  "verified_published",
  "held",
  "failed",
  "cancelled",
] as const;

export type GrowthContentState = (typeof GROWTH_CONTENT_STATES)[number];

const TRANSITIONS: Record<GrowthContentState, GrowthContentState[]> = {
  draft: ["reviewed", "held", "cancelled"],
  reviewed: ["approved", "draft", "held", "cancelled"],
  approved: ["queued", "draft", "held", "cancelled"],
  queued: [
    "provider_confirmed_scheduled",
    "failed",
    "held",
    "cancelled",
  ],
  provider_confirmed_scheduled: ["verified_published", "failed", "held"],
  verified_published: [],
  held: ["draft", "cancelled"],
  failed: ["draft", "cancelled"],
  cancelled: [],
};

export function canTransitionGrowthContent(
  from: GrowthContentState,
  to: GrowthContentState,
): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertTransitionGrowthContent(
  from: GrowthContentState,
  to: GrowthContentState,
): void {
  if (!canTransitionGrowthContent(from, to)) {
    throw new Error(`Invalid growth content transition: ${from} → ${to}`);
  }
}

/** Editing content invalidates any prior approval. */
export function editingInvalidatesApproval(
  previousHash: string,
  nextHash: string,
): boolean {
  return previousHash !== nextHash;
}

export function computeContentApprovalHash(
  payload: GrowthContentPayload,
): string {
  const canonical = JSON.stringify({
    text: payload.text,
    mediaUrls: payload.mediaUrls ?? [],
    altTexts: payload.altTexts ?? [],
    brandExternalId: payload.brandExternalId,
    networks: [...payload.networks].sort(),
    scheduledAtUtc: payload.scheduledAtUtc ?? null,
    timezone: payload.timezone,
  });
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

export type GrowthApprovalBinding = {
  contentHash: string;
  brandExternalId: string;
  networks: string[];
  scheduledAtUtc: string | null;
  mediaUrls: string[];
};

export function approvalMatchesPayload(
  binding: GrowthApprovalBinding,
  payload: GrowthContentPayload,
): boolean {
  const hash = computeContentApprovalHash(payload);
  if (hash !== binding.contentHash) return false;
  if (payload.brandExternalId !== binding.brandExternalId) return false;
  const nets = [...payload.networks].sort().join(",");
  const bound = [...binding.networks].sort().join(",");
  if (nets !== bound) return false;
  if ((payload.scheduledAtUtc ?? null) !== binding.scheduledAtUtc) return false;
  const media = [...(payload.mediaUrls ?? [])].sort().join(",");
  const boundMedia = [...binding.mediaUrls].sort().join(",");
  return media === boundMedia;
}
