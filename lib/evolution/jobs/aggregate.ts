import { Prisma } from "@prisma/client";

import { evolutionConfig } from "@/lib/config/evolution";
import { prisma } from "@/lib/prisma";

import { purgeExpiredEvolutionTelemetry } from "../telemetry/ingest";

export type AggregateResult = {
  bucketsUpserted: number;
  suppressedBuckets: number;
  purgedEvents: number;
};

function floorToHour(d: Date): Date {
  const x = new Date(d);
  x.setUTCMinutes(0, 0, 0);
  return x;
}

/**
 * Aggregate Search telemetry into k-anonymous buckets.
 * Counts below kThreshold are stored as suppressed with count=0 exposed.
 */
export async function runEvolutionAggregation(input?: {
  module?: string;
  lookbackHours?: number;
}): Promise<AggregateResult> {
  const moduleName = input?.module ?? "search";
  const lookbackHours = input?.lookbackHours ?? 24;
  const k = evolutionConfig.aggregationKThreshold;
  const since = new Date(Date.now() - lookbackHours * 3600_000);

  const events = await prisma.evolutionTelemetryEvent.findMany({
    where: {
      module: moduleName,
      occurredAt: { gte: since },
    },
    select: {
      routeTemplate: true,
      interactionCategory: true,
      workflowOutcome: true,
      errorCategory: true,
      tenantKey: true,
      organisationId: true,
      deploymentId: true,
      occurredAt: true,
    },
  });

  type AccKey = string;
  const acc = new Map<
    AccKey,
    {
      module: string;
      routeTemplate: string;
      metricKey: string;
      bucketStart: Date;
      tenantKey: string;
      organisationId: string | null;
      deploymentId: string | null;
      count: number;
    }
  >();

  for (const e of events) {
    const bucketStart = floorToHour(e.occurredAt);
    const metricKey = e.errorCategory
      ? `error:${e.errorCategory}`
      : e.workflowOutcome
        ? `workflow:${e.workflowOutcome}`
        : `interaction:${e.interactionCategory}`;
    const key = [
      moduleName,
      e.routeTemplate,
      metricKey,
      bucketStart.toISOString(),
      e.tenantKey,
      e.organisationId ?? "",
    ].join("|");
    const existing = acc.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      acc.set(key, {
        module: moduleName,
        routeTemplate: e.routeTemplate,
        metricKey,
        bucketStart,
        tenantKey: e.tenantKey,
        organisationId: e.organisationId,
        deploymentId: e.deploymentId,
        count: 1,
      });
    }
  }

  let bucketsUpserted = 0;
  let suppressedBuckets = 0;

  for (const row of acc.values()) {
    const suppressed = row.count > 0 && row.count < k;
    if (suppressed) suppressedBuckets += 1;
    const bucketEnd = new Date(row.bucketStart.getTime() + 3600_000);
    const organisationScope = row.organisationId ?? "none";
    await prisma.evolutionAggregateBucket.upsert({
      where: {
        module_routeTemplate_metricKey_bucketStart_tenantKey_organisationScope: {
          module: row.module,
          routeTemplate: row.routeTemplate,
          metricKey: row.metricKey,
          bucketStart: row.bucketStart,
          tenantKey: row.tenantKey,
          organisationScope,
        },
      },
      create: {
        module: row.module,
        routeTemplate: row.routeTemplate,
        metricKey: row.metricKey,
        bucketStart: row.bucketStart,
        bucketEnd,
        count: suppressed ? 0 : row.count,
        suppressed,
        kThreshold: k,
        tenantKey: row.tenantKey,
        organisationScope,
        organisationId: row.organisationId,
        deploymentId: row.deploymentId,
        payloadJson: {
          rawCountHidden: suppressed,
        } as Prisma.InputJsonValue,
      },
      update: {
        count: suppressed ? 0 : row.count,
        suppressed,
        kThreshold: k,
        organisationId: row.organisationId,
        deploymentId: row.deploymentId,
        payloadJson: {
          rawCountHidden: suppressed,
        } as Prisma.InputJsonValue,
      },
    });
    bucketsUpserted += 1;
  }

  const purged = await purgeExpiredEvolutionTelemetry();
  return {
    bucketsUpserted,
    suppressedBuckets,
    purgedEvents: purged.deleted,
  };
}
