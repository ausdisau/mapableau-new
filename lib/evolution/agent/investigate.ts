import { Prisma } from "@prisma/client";

import { isEvolutionInvestigationAllowed } from "@/lib/config/evolution";
import { prisma } from "@/lib/prisma";

import { evaluateEvolutionGovernance } from "../guardian/governance";
import { isEvolutionPaused } from "../jobs/control-state";
import { runAllowlistedEvolutionQuery } from "./queries";
import { sanitiseUntrustedText } from "./prompt-injection";

export type InvestigationResult = {
  findingsCreated: number;
  reportsCreated: number;
  skippedReason?: string;
};

function classifyDefectVsAvailability(metricKey: string): string {
  if (metricKey.includes("unavailable") || metricKey.includes("timeout")) {
    return "service_availability";
  }
  if (metricKey.startsWith("error:") || metricKey.startsWith("workflow:failed")) {
    return "software_defect_candidate";
  }
  return "unclear";
}

/**
 * Adaptive Experience Intelligence Agent — read-only aggregates only.
 */
export async function runEvolutionInvestigation(input?: {
  tenantKey?: string;
  objective?: string;
}): Promise<InvestigationResult> {
  if (!(await (async () => {
    if (await isEvolutionPaused()) return false;
    return isEvolutionInvestigationAllowed();
  })())) {
    return {
      findingsCreated: 0,
      reportsCreated: 0,
      skippedReason: "investigation_disabled_or_paused",
    };
  }

  const tenantKey = input?.tenantKey ?? "default";
  const objective = input?.objective
    ? sanitiseUntrustedText(input.objective)
    : "reduce_search_friction";

  const governance = evaluateEvolutionGovernance({
    objective,
    highImpact: false,
    differentialImpactEvaluated: false,
    statisticallyMeaningful: false,
    touchesProtectedLogic: false,
    uncertaintyScore: 0.4,
  });
  if (governance.decision === "refuse") {
    return {
      findingsCreated: 0,
      reportsCreated: 0,
      skippedReason: governance.reasons.join(","),
    };
  }

  const [errors, failures, deployments] = await Promise.all([
    runAllowlistedEvolutionQuery("search_error_rate_by_route", { tenantKey }),
    runAllowlistedEvolutionQuery("search_workflow_failures", { tenantKey }),
    runAllowlistedEvolutionQuery("search_deployment_correlation", {
      tenantKey,
    }),
  ]);

  const friction = [...errors, ...failures].filter((b) => b.count >= 5);
  if (friction.length === 0) {
    return {
      findingsCreated: 0,
      reportsCreated: 0,
      skippedReason: "insufficient_evidence",
    };
  }

  // Group by route + metric for recurring friction.
  const byRoute = new Map<string, typeof friction>();
  for (const row of friction) {
    const key = `${row.routeTemplate}::${row.metricKey}`;
    const list = byRoute.get(key) ?? [];
    list.push(row);
    byRoute.set(key, list);
  }

  let findingsCreated = 0;
  let reportsCreated = 0;

  for (const [key, rows] of byRoute) {
    const [routeTemplate, metricKey] = key.split("::");
    const total = rows.reduce((s, r) => s + r.count, 0);
    if (total < 5) continue;

    const defectVsAvailability = classifyDefectVsAvailability(metricKey);
    const correlatedDeployments = deployments.filter(
      (d) => d.metricKey === metricKey && (d._sum.count ?? 0) > 0,
    );

    const uncertainty =
      defectVsAvailability === "unclear"
        ? 0.8
        : correlatedDeployments.length > 0
          ? 0.35
          : 0.55;
    const risk = Math.min(1, total / 50);
    const highImpact = risk >= 0.7 || uncertainty >= 0.75;

    const gov = evaluateEvolutionGovernance({
      objective,
      highImpact,
      differentialImpactEvaluated: false,
      statisticallyMeaningful: total >= 30,
      touchesProtectedLogic: false,
      uncertaintyScore: uncertainty,
    });

    const status =
      gov.decision === "escalate"
        ? "escalated"
        : uncertainty < 0.5 && total >= 10
          ? "verified"
          : "open";

    const title = sanitiseUntrustedText(
      `Search friction on ${routeTemplate} (${metricKey})`,
    );
    const summary = sanitiseUntrustedText(
      `Recurring ${metricKey} observed ${total} times across ${rows.length} hour buckets. Classified as ${defectVsAvailability}.`,
    );

    const finding = await prisma.evolutionFinding.create({
      data: {
        module: "search",
        title,
        summary,
        status,
        anomalyKind: "recurring_friction",
        defectVsAvailability,
        uncertaintyScore: uncertainty,
        riskScore: risk,
        highImpact,
        differentialImpactJson: highImpact
          ? ({
              status: "insufficient_power",
              note: "Differential impact across accessibility needs not yet evaluated",
            } as Prisma.InputJsonValue)
          : undefined,
        evidenceJson: {
          routeTemplate,
          metricKey,
          total,
          buckets: rows.length,
          deployments: correlatedDeployments.slice(0, 5),
        } as Prisma.InputJsonValue,
        deploymentId: rows[0]?.deploymentId ?? null,
        tenantKey,
        organisationId: rows[0]?.organisationId ?? null,
        hypotheses: {
          create: [
            {
              statement: sanitiseUntrustedText(
                `Software defect in Search handling for ${routeTemplate}`,
              ),
              status: "proposed",
              supportScore: defectVsAvailability === "software_defect_candidate" ? 0.6 : 0.3,
            },
            {
              statement: sanitiseUntrustedText(
                `Upstream service availability issue affecting ${routeTemplate}`,
              ),
              status: "competing",
              supportScore: defectVsAvailability === "service_availability" ? 0.6 : 0.3,
            },
          ],
        },
      },
    });
    findingsCreated += 1;

    await prisma.evolutionInvestigationReport.create({
      data: {
        findingId: finding.id,
        governance: gov.decision,
        reportJson: {
          title,
          competingHypotheses: 2,
          defectVsAvailability,
          uncertainty,
          risk,
          governanceReasons: gov.reasons,
          evidenceRefs: { routeTemplate, metricKey, total },
        } as Prisma.InputJsonValue,
      },
    });
    reportsCreated += 1;
  }

  return { findingsCreated, reportsCreated };
}
