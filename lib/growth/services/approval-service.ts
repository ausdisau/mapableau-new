import { growthFlagsConfig } from "@/lib/growth/config/flags";
import {
  assertTransitionGrowthContent,
  computeContentApprovalHash,
  type GrowthContentState,
} from "@/lib/growth/content/state-machine";
import { validateGrowthContentText } from "@/lib/growth/privacy/guards";
import { resolveMarketingProvider } from "@/lib/growth/providers/factory";
import type { GrowthContentPayload } from "@/lib/growth/providers/types";
import { appendGrowthAuditEvent } from "@/lib/growth/services/audit";
import { prisma } from "@/lib/prisma";

export async function approveGrowthDraft(input: {
  draftId: string;
  actorUserId: string;
}): Promise<{ ok: true; approvalId: string } | { ok: false; error: string }> {
  if (growthFlagsConfig.isEmergencyPaused()) {
    return { ok: false, error: "Emergency pause active" };
  }

  const draft = await prisma.growthContentDraft.findUnique({
    where: { id: input.draftId },
    include: { brand: true },
  });
  if (!draft) return { ok: false, error: "Draft not found" };

  const privacy = validateGrowthContentText(draft.text);
  if (!privacy.ok) return { ok: false, error: privacy.message };

  const payload: GrowthContentPayload = {
    text: draft.text,
    mediaUrls: draft.mediaUrls,
    altTexts: draft.altTexts,
    brandExternalId: draft.brand.externalBrandId,
    networks: draft.networks as GrowthContentPayload["networks"],
    scheduledAtUtc: draft.scheduledAtUtc?.toISOString(),
    timezone: draft.timezone,
  };
  const contentHash = computeContentApprovalHash(payload);
  if (contentHash !== draft.contentHash) {
    return { ok: false, error: "Draft content hash mismatch — re-save draft" };
  }

  const current = draft.state as GrowthContentState;
  try {
    if (current === "draft") {
      assertTransitionGrowthContent("draft", "reviewed");
      assertTransitionGrowthContent("reviewed", "approved");
    } else {
      assertTransitionGrowthContent(current, "approved");
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid transition",
    };
  }

  const approval = await prisma.growthApproval.create({
    data: {
      draftId: draft.id,
      contentHash,
      brandExternalId: draft.brand.externalBrandId,
      networks: draft.networks,
      mediaUrls: draft.mediaUrls,
      scheduledAtUtc: draft.scheduledAtUtc,
      approvedByUserId: input.actorUserId,
    },
  });

  await prisma.growthContentDraft.update({
    where: { id: draft.id },
    data: { state: "approved" },
  });

  await appendGrowthAuditEvent({
    action: "growth.draft.approved",
    actorUserId: input.actorUserId,
    brandId: draft.brandId,
    draftId: draft.id,
    detail: { approvalId: approval.id, contentHash },
  });

  return { ok: true, approvalId: approval.id };
}

export async function queueApprovedDraft(input: {
  draftId: string;
  actorUserId: string;
  authorisedMutation?: boolean;
}): Promise<
  | { ok: true; dryRun: boolean; externalPostId?: string; message: string }
  | { ok: false; error: string }
> {
  if (growthFlagsConfig.isEmergencyPaused()) {
    return { ok: false, error: "Emergency pause active" };
  }

  const draft = await prisma.growthContentDraft.findUnique({
    where: { id: input.draftId },
    include: {
      brand: true,
      approvals: { where: { revokedAt: null }, orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  if (!draft) return { ok: false, error: "Draft not found" };
  if (draft.state !== "approved" && draft.state !== "queued") {
    return { ok: false, error: "Draft must be approved before queueing" };
  }

  const approval = draft.approvals[0];
  if (!approval) return { ok: false, error: "No active approval" };

  const payload: GrowthContentPayload = {
    text: draft.text,
    mediaUrls: draft.mediaUrls,
    altTexts: draft.altTexts,
    brandExternalId: draft.brand.externalBrandId,
    networks: draft.networks as GrowthContentPayload["networks"],
    scheduledAtUtc: draft.scheduledAtUtc?.toISOString(),
    timezone: draft.timezone,
  };
  const hash = computeContentApprovalHash(payload);
  if (hash !== approval.contentHash) {
    await prisma.growthApproval.update({
      where: { id: approval.id },
      data: { revokedAt: new Date() },
    });
    await prisma.growthContentDraft.update({
      where: { id: draft.id },
      data: { state: "draft" },
    });
    return {
      ok: false,
      error: "Content changed since approval — approval revoked",
    };
  }

  const provider = resolveMarketingProvider();
  const result = await provider.scheduleApprovedContent(payload, {
    approvalHash: approval.contentHash,
    authorisedMutation: input.authorisedMutation === true,
    dryRun: !growthFlagsConfig.isLivePublishEnabled(),
  });

  if (!result.ok) {
    return { ok: false, error: result.message };
  }

  assertTransitionGrowthContent(
    draft.state as GrowthContentState,
    "queued",
  );
  await prisma.growthContentDraft.update({
    where: { id: draft.id },
    data: { state: "queued" },
  });

  if (result.externalPostId) {
    await prisma.growthExternalPostIdentity.upsert({
      where: {
        providerId_externalPostId: {
          providerId: provider.providerId,
          externalPostId: result.externalPostId,
        },
      },
      create: {
        brandId: draft.brandId,
        draftId: draft.id,
        externalPostId: result.externalPostId,
        providerId: provider.providerId,
        remoteStatus: result.status,
        approvalHash: approval.contentHash,
      },
      update: {
        remoteStatus: result.status,
        approvalHash: approval.contentHash,
        lastReconciledAt: new Date(),
      },
    });
  }

  await appendGrowthAuditEvent({
    action: "growth.draft.queued",
    actorUserId: input.actorUserId,
    brandId: draft.brandId,
    draftId: draft.id,
    detail: {
      dryRun: result.dryRun,
      externalPostId: result.externalPostId,
      status: result.status,
    },
  });

  return {
    ok: true,
    dryRun: result.dryRun,
    externalPostId: result.externalPostId,
    message: result.message,
  };
}
