import { growthFlagsConfig } from "@/lib/growth/config/flags";
import { computeContentApprovalHash } from "@/lib/growth/content/state-machine";
import { validateGrowthContentText } from "@/lib/growth/privacy/guards";
import { resolveMarketingProvider } from "@/lib/growth/providers/factory";
import type { GrowthContentPayload } from "@/lib/growth/providers/types";
import { appendGrowthAuditEvent } from "@/lib/growth/services/audit";
import { prisma } from "@/lib/prisma";

export type WeeklyBriefResult = {
  ok: boolean;
  skipped?: boolean;
  dryRun: boolean;
  runId?: string;
  windowKey: string;
  hypothesisCount: number;
  draftCount: number;
  message: string;
};

function utcWeekWindowKey(now = new Date()): string {
  const d = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(
    ((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7,
  );
  return `weekly:${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/**
 * Evidence-backed weekly opportunity brief.
 * Uses deterministic synthetic generation by default; does not call OpenAI
 * unless growth is enabled and a future MAPABLE_GROWTH_AI_BRIEF flag is set.
 * Never infers disability or sensitive traits.
 */
export async function runGrowthWeeklyBrief(options?: {
  force?: boolean;
  now?: Date;
}): Promise<WeeklyBriefResult> {
  const now = options?.now ?? new Date();
  const windowKey = utcWeekWindowKey(now);
  const dryRun = true;

  if (!options?.force && !growthFlagsConfig.isCronEnabled()) {
    if (!growthFlagsConfig.isEnabled()) {
      return {
        ok: true,
        skipped: true,
        dryRun: true,
        windowKey,
        hypothesisCount: 0,
        draftCount: 0,
        message: "Growth disabled or cron not enabled — skipped",
      };
    }
  }

  if (growthFlagsConfig.isEmergencyPaused()) {
    return {
      ok: true,
      skipped: true,
      dryRun: true,
      windowKey,
      hypothesisCount: 0,
      draftCount: 0,
      message: "Emergency pause — weekly brief skipped",
    };
  }

  const existing = await prisma.growthRun.findUnique({
    where: { kind_windowKey: { kind: "weekly_brief", windowKey } },
  });
  if (existing?.status === "succeeded") {
    return {
      ok: true,
      skipped: true,
      dryRun: existing.dryRun,
      runId: existing.id,
      windowKey,
      hypothesisCount: 0,
      draftCount: 0,
      message: "Idempotent skip — week already succeeded",
    };
  }

  const provider = resolveMarketingProvider();
  const run = existing
    ? await prisma.growthRun.update({
        where: { id: existing.id },
        data: {
          status: "running",
          startedAt: now,
          providerId: provider.providerId,
          dryRun,
        },
      })
    : await prisma.growthRun.create({
        data: {
          kind: "weekly_brief",
          status: "running",
          windowKey,
          providerId: provider.providerId,
          dryRun,
          startedAt: now,
        },
      });

  try {
    const brands = await provider.discoverBrands();
    let hypothesisCount = 0;
    let draftCount = 0;

    for (const brand of brands.filter((b) => b.connected).slice(0, 10)) {
      const dbBrand = await prisma.growthBrand.upsert({
        where: { externalBrandId: brand.externalBrandId },
        create: {
          externalBrandId: brand.externalBrandId,
          name: brand.name,
          timezone: brand.timezone,
          connected: brand.connected,
          providerId: provider.providerId,
        },
        update: {
          name: brand.name,
          connected: brand.connected,
          providerId: provider.providerId,
        },
      });

      const snapshots = await prisma.growthMetricSnapshot.findMany({
        where: { brandId: dbBrand.id },
        include: { metric: true },
        orderBy: { asOfUtc: "desc" },
        take: 20,
      });

      const evidence = snapshots.map((s) => ({
        metricKey: s.metric.metricKey,
        value: s.value,
        provenance: s.provenance,
        asOfUtc: s.asOfUtc.toISOString(),
        reason: s.reason,
      }));

      const hypothesis = await prisma.growthCampaignHypothesis.create({
        data: {
          brandId: dbBrand.id,
          title: `Accessible discovery brief for ${brand.name}`,
          statement:
            "Public informational content that explains MapAble capabilities in plain language may improve meaningful enquiries. Evaluate by successful discovery outcomes, not clicks alone.",
          evidenceJson: evidence,
          competingExplanations: [
            "Seasonality or platform algorithm changes may explain metric movement.",
            "Sample size may be too small for causal claims.",
          ],
          sampleSize: evidence.length,
          status: "proposed",
        },
      });
      hypothesisCount += 1;

      const draftText =
        "MapAble helps people explore accessibility information and disability support options across Australia. This post is a draft for editorial review — captions and alt text required before any public schedule.";
      const privacy = validateGrowthContentText(draftText);
      if (!privacy.ok) continue;

      const payload: GrowthContentPayload = {
        text: draftText,
        mediaUrls: [],
        altTexts: [],
        brandExternalId: brand.externalBrandId,
        networks: ["linkedin"],
        timezone: brand.timezone,
      };
      const contentHash = computeContentApprovalHash(payload);

      await prisma.growthContentDraft.create({
        data: {
          brandId: dbBrand.id,
          hypothesisId: hypothesis.id,
          version: 1,
          state: "draft",
          text: draftText,
          mediaUrls: [],
          altTexts: ["Decorative brand imagery placeholder — replace before publish"],
          networks: ["linkedin"],
          timezone: brand.timezone,
          contentHash,
        },
      });
      draftCount += 1;

      await prisma.growthLearningPrecedent.create({
        data: {
          brandId: dbBrand.id,
          title: "Prefer enquiry quality over vanity metrics",
          lesson:
            "Record competing explanations and metric comparability before promoting a hypothesis.",
          evidenceJson: { windowKey, hypothesisId: hypothesis.id },
        },
      });
    }

    await prisma.growthRun.update({
      where: { id: run.id },
      data: {
        status: "succeeded",
        finishedAt: new Date(),
        summaryJson: { hypothesisCount, draftCount, providerId: provider.providerId },
      },
    });

    await appendGrowthAuditEvent({
      action: "growth.weekly_brief.completed",
      detail: { runId: run.id, hypothesisCount, draftCount, windowKey },
    });

    return {
      ok: true,
      dryRun,
      runId: run.id,
      windowKey,
      hypothesisCount,
      draftCount,
      message: "Weekly brief completed (drafts require editorial approval)",
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Weekly brief failed";
    await prisma.growthRun.update({
      where: { id: run.id },
      data: {
        status: "failed",
        finishedAt: new Date(),
        errorMessage: message,
      },
    });
    return {
      ok: false,
      dryRun,
      runId: run.id,
      windowKey,
      hypothesisCount: 0,
      draftCount: 0,
      message,
    };
  }
}
