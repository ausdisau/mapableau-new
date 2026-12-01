/**
 * Allowlisted read-only analytical queries for the Adaptive Experience Agent.
 * No arbitrary SQL — only these builders may touch Evolution tables.
 */

import { prisma } from "@/lib/prisma";

export const EVOLUTION_ALLOWLISTED_QUERY_IDS = [
  "search_aggregate_buckets_recent",
  "search_error_rate_by_route",
  "search_workflow_failures",
  "search_findings_open",
  "search_deployment_correlation",
] as const;

export type EvolutionQueryId = (typeof EVOLUTION_ALLOWLISTED_QUERY_IDS)[number];

export async function runAllowlistedEvolutionQuery(
  queryId: EvolutionQueryId,
  opts?: { tenantKey?: string; hours?: number; organisationId?: string },
) {
  const tenantKey = opts?.tenantKey ?? "default";
  const hours = opts?.hours ?? 48;
  const since = new Date(Date.now() - hours * 3600_000);
  const organisationId = opts?.organisationId;

  switch (queryId) {
    case "search_aggregate_buckets_recent":
      return prisma.evolutionAggregateBucket.findMany({
        where: {
          module: "search",
          tenantKey,
          ...(organisationId ? { organisationId } : {}),
          bucketStart: { gte: since },
          suppressed: false,
        },
        orderBy: { bucketStart: "desc" },
        take: 200,
      });
    case "search_error_rate_by_route": {
      const rows = await prisma.evolutionAggregateBucket.findMany({
        where: {
          module: "search",
          tenantKey,
          ...(organisationId ? { organisationId } : {}),
          metricKey: { startsWith: "error:" },
          bucketStart: { gte: since },
          suppressed: false,
        },
        take: 200,
      });
      return rows;
    }
    case "search_workflow_failures":
      return prisma.evolutionAggregateBucket.findMany({
        where: {
          module: "search",
          tenantKey,
          ...(organisationId ? { organisationId } : {}),
          metricKey: { in: ["workflow:failed", "workflow:abandoned"] },
          bucketStart: { gte: since },
          suppressed: false,
        },
        take: 200,
      });
    case "search_findings_open":
      return prisma.evolutionFinding.findMany({
        where: {
          module: "search",
          tenantKey,
          status: { in: ["open", "investigating", "verified", "escalated"] },
        },
        include: { hypotheses: true },
        take: 50,
      });
    case "search_deployment_correlation":
      return prisma.evolutionAggregateBucket.groupBy({
        by: ["deploymentId", "metricKey"],
        where: {
          module: "search",
          tenantKey,
          bucketStart: { gte: since },
          suppressed: false,
          deploymentId: { not: null },
        },
        _sum: { count: true },
      });
    default: {
      const _exhaustive: never = queryId;
      throw new Error(`Query not allowlisted: ${String(_exhaustive)}`);
    }
  }
}
