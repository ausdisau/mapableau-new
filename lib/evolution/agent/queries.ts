/**
 * Allowlisted read-only analytical queries for the Adaptive Experience Agent.
 * No arbitrary SQL — only these builders may touch Evolution tables.
 */

import type {
  EvolutionAggregateBucket,
  EvolutionFinding,
  EvolutionHypothesis,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";

export const EVOLUTION_ALLOWLISTED_QUERY_IDS = [
  "search_aggregate_buckets_recent",
  "search_error_rate_by_route",
  "search_workflow_failures",
  "search_findings_open",
  "search_deployment_correlation",
] as const;

export type EvolutionQueryId = (typeof EVOLUTION_ALLOWLISTED_QUERY_IDS)[number];

export type EvolutionFindingWithHypotheses = EvolutionFinding & {
  hypotheses: EvolutionHypothesis[];
};

export type EvolutionDeploymentCorrelationRow = {
  deploymentId: string | null;
  metricKey: string;
  _sum: { count: number | null };
};

type QueryOpts = {
  tenantKey?: string;
  hours?: number;
  organisationId?: string;
};

function resolveWindow(opts?: QueryOpts) {
  const tenantKey = opts?.tenantKey ?? "default";
  const hours = opts?.hours ?? 48;
  const since = new Date(Date.now() - hours * 3600_000);
  return { tenantKey, since, organisationId: opts?.organisationId };
}

export async function querySearchAggregateBucketsRecent(
  opts?: QueryOpts,
): Promise<EvolutionAggregateBucket[]> {
  const { tenantKey, since, organisationId } = resolveWindow(opts);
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
}

export async function querySearchErrorRateByRoute(
  opts?: QueryOpts,
): Promise<EvolutionAggregateBucket[]> {
  const { tenantKey, since, organisationId } = resolveWindow(opts);
  return prisma.evolutionAggregateBucket.findMany({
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
}

export async function querySearchWorkflowFailures(
  opts?: QueryOpts,
): Promise<EvolutionAggregateBucket[]> {
  const { tenantKey, since, organisationId } = resolveWindow(opts);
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
}

export async function querySearchFindingsOpen(
  opts?: QueryOpts,
): Promise<EvolutionFindingWithHypotheses[]> {
  const { tenantKey } = resolveWindow(opts);
  return prisma.evolutionFinding.findMany({
    where: {
      module: "search",
      tenantKey,
      status: { in: ["open", "investigating", "verified", "escalated"] },
    },
    include: { hypotheses: true },
    take: 50,
  });
}

export async function querySearchDeploymentCorrelation(
  opts?: QueryOpts,
): Promise<EvolutionDeploymentCorrelationRow[]> {
  const { tenantKey, since } = resolveWindow(opts);
  const rows = await prisma.evolutionAggregateBucket.groupBy({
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
  return rows;
}

/**
 * Dispatch helper kept for allowlist enforcement / exhaustive switch.
 */
export async function runAllowlistedEvolutionQuery(
  queryId: EvolutionQueryId,
  opts?: QueryOpts,
): Promise<unknown> {
  switch (queryId) {
    case "search_aggregate_buckets_recent":
      return querySearchAggregateBucketsRecent(opts);
    case "search_error_rate_by_route":
      return querySearchErrorRateByRoute(opts);
    case "search_workflow_failures":
      return querySearchWorkflowFailures(opts);
    case "search_findings_open":
      return querySearchFindingsOpen(opts);
    case "search_deployment_correlation":
      return querySearchDeploymentCorrelation(opts);
    default: {
      const _exhaustive: never = queryId;
      throw new Error(`Query not allowlisted: ${String(_exhaustive)}`);
    }
  }
}
