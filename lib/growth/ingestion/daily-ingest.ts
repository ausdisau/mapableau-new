import { growthFlagsConfig } from "@/lib/growth/config/flags";
import { resolveMarketingProvider } from "@/lib/growth/providers/factory";
import { appendGrowthAuditEvent } from "@/lib/growth/services/audit";
import { prisma } from "@/lib/prisma";

const DEFAULT_METRICS = ["impressions", "engagements", "link_clicks"] as const;
const MAX_BRANDS = 25;

export type DailyIngestResult = {
  ok: boolean;
  skipped?: boolean;
  dryRun: boolean;
  runId?: string;
  windowKey: string;
  brandCount: number;
  snapshotCount: number;
  message: string;
};

function utcDayWindowKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function utcDayWindow(now = new Date()): { startUtc: Date; endUtc: Date } {
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1),
  );
  const end = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  return { startUtc: start, endUtc: end };
}

async function ensureMetricDefinition(metricKey: string, label: string) {
  return prisma.growthMetricDefinition.upsert({
    where: { metricKey },
    create: { metricKey, label, unit: "count", supported: true },
    update: { label },
  });
}

export async function runGrowthDailyIngest(options?: {
  force?: boolean;
  now?: Date;
}): Promise<DailyIngestResult> {
  const now = options?.now ?? new Date();
  const windowKey = `daily:${utcDayWindowKey(now)}`;
  const dryRun = !growthFlagsConfig.isLivePublishEnabled();

  if (!options?.force && !growthFlagsConfig.isCronEnabled()) {
    if (!growthFlagsConfig.isEnabled()) {
      return {
        ok: true,
        skipped: true,
        dryRun: true,
        windowKey,
        brandCount: 0,
        snapshotCount: 0,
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
      brandCount: 0,
      snapshotCount: 0,
      message: "Emergency pause — ingest skipped",
    };
  }

  const existing = await prisma.growthRun.findUnique({
    where: { kind_windowKey: { kind: "daily_ingest", windowKey } },
  });
  if (existing && existing.status === "succeeded") {
    return {
      ok: true,
      skipped: true,
      dryRun: existing.dryRun,
      runId: existing.id,
      windowKey,
      brandCount: 0,
      snapshotCount: 0,
      message: "Idempotent skip — window already succeeded",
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
          errorMessage: null,
        },
      })
    : await prisma.growthRun.create({
        data: {
          kind: "daily_ingest",
          status: "running",
          windowKey,
          providerId: provider.providerId,
          dryRun,
          startedAt: now,
        },
      });

  try {
    const brands = (await provider.discoverBrands()).slice(0, MAX_BRANDS);
    const { startUtc, endUtc } = utcDayWindow(now);
    let snapshotCount = 0;

    for (const metricKey of DEFAULT_METRICS) {
      await ensureMetricDefinition(metricKey, metricKey.replace(/_/g, " "));
    }

    for (const brand of brands) {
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

      const channels = await provider.discoverChannels(brand.externalBrandId);
      for (const ch of channels.slice(0, 20)) {
        await prisma.growthChannel.upsert({
          where: {
            brandId_externalChannelId: {
              brandId: dbBrand.id,
              externalChannelId: ch.externalChannelId,
            },
          },
          create: {
            brandId: dbBrand.id,
            externalChannelId: ch.externalChannelId,
            network: ch.network,
            displayName: ch.displayName,
            connected: ch.connected,
            provenance: ch.provenance,
          },
          update: {
            displayName: ch.displayName,
            connected: ch.connected,
            provenance: ch.provenance,
            network: ch.network,
          },
        });
      }

      const metrics = await provider.fetchAggregateMetrics({
        brandExternalId: brand.externalBrandId,
        metricKeys: [...DEFAULT_METRICS],
        window: {
          startUtc: startUtc.toISOString(),
          endUtc: endUtc.toISOString(),
        },
      });

      for (const m of metrics) {
        const def = await prisma.growthMetricDefinition.findUnique({
          where: { metricKey: m.metricKey },
        });
        if (!def) continue;
        // Nullable channelId breaks compound upsert; find-then-write instead.
        const existingSnap = await prisma.growthMetricSnapshot.findFirst({
          where: {
            brandId: dbBrand.id,
            channelId: null,
            metricId: def.id,
            windowStartUtc: startUtc,
            windowEndUtc: endUtc,
          },
        });
        if (existingSnap) {
          await prisma.growthMetricSnapshot.update({
            where: { id: existingSnap.id },
            data: {
              value: m.value,
              provenance: m.provenance,
              asOfUtc: new Date(m.asOfUtc),
              reason: m.reason,
              runId: run.id,
            },
          });
        } else {
          await prisma.growthMetricSnapshot.create({
            data: {
              brandId: dbBrand.id,
              channelId: null,
              metricId: def.id,
              value: m.value,
              windowStartUtc: startUtc,
              windowEndUtc: endUtc,
              provenance: m.provenance,
              asOfUtc: new Date(m.asOfUtc),
              reason: m.reason,
              runId: run.id,
            },
          });
        }
        snapshotCount += 1;
      }
    }

    await prisma.growthRun.update({
      where: { id: run.id },
      data: {
        status: "succeeded",
        finishedAt: new Date(),
        summaryJson: {
          brandCount: brands.length,
          snapshotCount,
          providerId: provider.providerId,
        },
      },
    });

    await appendGrowthAuditEvent({
      action: "growth.ingest.completed",
      detail: {
        runId: run.id,
        brandCount: brands.length,
        snapshotCount,
        windowKey,
      },
    });

    return {
      ok: true,
      dryRun,
      runId: run.id,
      windowKey,
      brandCount: brands.length,
      snapshotCount,
      message: "Daily ingest completed",
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Ingest failed";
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
      brandCount: 0,
      snapshotCount: 0,
      message,
    };
  }
}
