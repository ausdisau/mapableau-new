import { Prisma } from "@prisma/client";

import { isEvolutionInvestigationAllowed } from "@/lib/config/evolution";
import { prisma } from "@/lib/prisma";

import { isEvolutionPaused } from "./control-state";

/**
 * Accessibility regression detection job (aggregate signal only).
 * Automated axe/Playwright remains necessary but insufficient for WCAG claims.
 */
export async function runEvolutionA11yScan(): Promise<{
  findingsCreated: number;
  skippedReason?: string;
}> {
  if ((await isEvolutionPaused()) || !isEvolutionInvestigationAllowed()) {
    return { findingsCreated: 0, skippedReason: "disabled_or_paused" };
  }

  const since = new Date(Date.now() - 7 * 86400_000);
  const feedback = await prisma.evolutionAggregateBucket.findMany({
    where: {
      module: "search",
      metricKey: { startsWith: "interaction:a11y_feedback" },
      bucketStart: { gte: since },
      suppressed: false,
    },
  });

  const total = feedback.reduce((s, r) => s + r.count, 0);
  if (total < 5) {
    return { findingsCreated: 0, skippedReason: "insufficient_evidence" };
  }

  await prisma.evolutionFinding.create({
    data: {
      module: "search",
      title: "Search accessibility feedback spike",
      summary: `Voluntary a11y feedback volume ${total} over 7 days. Automated checks are necessary but insufficient for WCAG 2.2 AA conformance.`,
      status: "open",
      anomalyKind: "a11y_regression_signal",
      defectVsAvailability: "software_defect_candidate",
      uncertaintyScore: 0.6,
      riskScore: Math.min(1, total / 40),
      highImpact: total >= 20,
      evidenceJson: {
        total,
        disclaimer:
          "Automated accessibility testing is necessary but insufficient to establish WCAG conformance.",
      } as Prisma.InputJsonValue,
      hypotheses: {
        create: [
          {
            statement:
              "Keyboard or screen-reader barrier introduced in Search UI",
            status: "proposed",
            supportScore: 0.5,
          },
          {
            statement: "Feedback volume reflects awareness campaign, not defect",
            status: "competing",
            supportScore: 0.4,
          },
        ],
      },
    },
  });

  return { findingsCreated: 1 };
}
