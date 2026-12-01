import { Prisma } from "@prisma/client";

import {
  evolutionConfig,
  isEvolutionRepairAllowed,
} from "@/lib/config/evolution";
import { prisma } from "@/lib/prisma";

import { sanitiseUntrustedText } from "../agent/prompt-injection";
import { evaluateEvolutionGovernance } from "../guardian/governance";
import { isEvolutionPaused } from "../jobs/control-state";
import {
  assertCannotDeployProduction,
  assertCannotMergeOwnPullRequests,
  assertCannotRunProductionMigrations,
  assertCannotWeakenCi,
  evaluateCandidatePatchEligibility,
  evaluateDraftPrAllowed,
} from "../policy/release-controls";

export type RepairCandidateResult = {
  status:
    | "skipped"
    | "draft_prepared"
    | "denied"
    | "timed_out"
    | "budget_exhausted";
  runId?: string;
  denialReason?: string;
  branchName?: string;
  draftPrUrl?: string | null;
};

/**
 * Prepare at most one Search-scoped draft repair candidate.
 * Does not merge, deploy, or mutate protected paths.
 * When CURSOR_API_KEY / gh credentials are absent, records a dry-run draft packet.
 */
export async function prepareEvolutionRepairCandidate(input?: {
  findingId?: string;
  overlappingPrUrls?: string[];
  existingIssueUrls?: string[];
  proposedFilePaths?: string[];
  costUnits?: number;
  timedOut?: boolean;
  createDraftPr?: (args: {
    branchName: string;
    title: string;
    body: string;
  }) => Promise<{ url: string } | null>;
}): Promise<RepairCandidateResult> {
  if ((await isEvolutionPaused()) || !isEvolutionRepairAllowed()) {
    return { status: "skipped", denialReason: "repair_disabled_or_paused" };
  }

  // Hard prohibitions always deny merge/deploy/migrate/CI edits.
  const merge = assertCannotMergeOwnPullRequests();
  if (merge.allowed) {
    return { status: "denied", denialReason: "invariant_broken_merge" };
  }
  assertCannotDeployProduction();
  assertCannotRunProductionMigrations();
  assertCannotWeakenCi();

  if (input?.overlappingPrUrls && input.overlappingPrUrls.length > 0) {
    const run = await prisma.evolutionRepairRun.create({
      data: {
        findingId: input.findingId,
        status: "skipped",
        denialReason: "duplicate_or_overlapping_work",
        evidenceJson: {
          overlappingPrUrls: input.overlappingPrUrls,
        } as Prisma.InputJsonValue,
        finishedAt: new Date(),
        lessonLearned: "Skipped: overlapping PR already open",
      },
    });
    return {
      status: "skipped",
      runId: run.id,
      denialReason: "duplicate_or_overlapping_work",
    };
  }

  const finding = input?.findingId
    ? await prisma.evolutionFinding.findUnique({
        where: { id: input.findingId },
        include: { hypotheses: true, reports: true },
      })
    : await prisma.evolutionFinding.findFirst({
        where: {
          module: "search",
          status: { in: ["verified"] },
          highImpact: false,
        },
        orderBy: { riskScore: "desc" },
        include: { hypotheses: true, reports: true },
      });

  if (!finding) {
    return { status: "skipped", denialReason: "insufficient_evidence" };
  }

  if (finding.status === "escalated" || finding.highImpact) {
    const run = await prisma.evolutionRepairRun.create({
      data: {
        findingId: finding.id,
        status: "skipped",
        denialReason: "high_impact_escalated",
        finishedAt: new Date(),
        lessonLearned: "High-impact findings require human accountability",
      },
    });
    return {
      status: "denied",
      runId: run.id,
      denialReason: "high_impact_escalated",
    };
  }

  const filePaths =
    input?.proposedFilePaths ??
    (["lib/search/apply-interpretation.ts", "tests/evolution/search-regression.test.ts"] as string[]);

  const costUnits = input?.costUnits ?? 10;
  const timedOut = Boolean(input?.timedOut);
  const evidenceComplete = Boolean(
    finding.reports.length > 0 && finding.hypotheses.length > 0,
  );

  const eligibility = evaluateCandidatePatchEligibility({
    filePaths,
    evidenceComplete,
    costUnitsUsed: costUnits,
    timedOut,
    highImpactEscalated: finding.highImpact,
  });

  if (!eligibility.allowed) {
    const status =
      eligibility.reason === "timeout_exhausted"
        ? "timed_out"
        : eligibility.reason === "budget_exhausted"
          ? "budget_exhausted"
          : "denied";
    const run = await prisma.evolutionRepairRun.create({
      data: {
        findingId: finding.id,
        status:
          status === "timed_out"
            ? "timed_out"
            : status === "budget_exhausted"
              ? "budget_exhausted"
              : "failed",
        denialReason: eligibility.reason,
        costUnits,
        evidenceJson: {
          detail: eligibility.detail,
          filePaths,
          existingIssueUrls: input?.existingIssueUrls ?? [],
        } as Prisma.InputJsonValue,
        finishedAt: new Date(),
        lessonLearned: eligibility.detail ?? eligibility.reason,
      },
    });
    return { status, runId: run.id, denialReason: eligibility.reason };
  }

  const draftGate = evaluateDraftPrAllowed(eligibility);
  if (!draftGate.allowed) {
    return { status: "denied", denialReason: draftGate.reason };
  }

  const gov = evaluateEvolutionGovernance({
    highImpact: finding.highImpact,
    differentialImpactEvaluated: false,
    statisticallyMeaningful: false,
    touchesProtectedLogic: false,
    uncertaintyScore: finding.uncertaintyScore,
  });
  if (gov.decision === "escalate" || gov.decision === "refuse") {
    await prisma.evolutionFinding.update({
      where: { id: finding.id },
      data: { status: "escalated" },
    });
    return { status: "denied", denialReason: gov.reasons.join(",") };
  }

  const branchName = `evolution/search-${finding.id.slice(0, 12)}`;
  const title = sanitiseUntrustedText(
    `[Evolution] Draft fix: ${finding.title}`,
  );
  const body = sanitiseUntrustedText(
    [
      "## MapAble Evolution draft repair",
      "",
      `Finding: ${finding.id}`,
      finding.summary,
      "",
      "### Evidence",
      "```json",
      JSON.stringify(finding.evidenceJson, null, 2),
      "```",
      "",
      "### Controls",
      "- Draft PR only — do not merge without human approval",
      `- Budget units used: ${costUnits}/${evolutionConfig.repairBudgetUnits}`,
      "- Preview must use synthetic data",
      "",
      "Autonomous production release remains disabled.",
    ].join("\n"),
    4000,
  );

  let draftPrUrl: string | null = null;
  if (input?.createDraftPr) {
    const pr = await input.createDraftPr({ branchName, title, body });
    draftPrUrl = pr?.url ?? null;
  }

  const run = await prisma.evolutionRepairRun.create({
    data: {
      findingId: finding.id,
      status: "succeeded",
      branchName,
      draftPrUrl,
      costUnits,
      evidenceJson: {
        findingId: finding.id,
        filePaths,
        dryRun: !draftPrUrl,
        existingIssueUrls: input?.existingIssueUrls ?? [],
      } as Prisma.InputJsonValue,
      testResultsJson: {
        lint: "pending_ci",
        typecheck: "pending_ci",
        unit: "pending_ci",
        a11y: "pending_ci",
      } as Prisma.InputJsonValue,
      finishedAt: new Date(),
    },
  });

  await prisma.evolutionFinding.update({
    where: { id: finding.id },
    data: { status: "patched_draft" },
  });

  return {
    status: "draft_prepared",
    runId: run.id,
    branchName,
    draftPrUrl,
  };
}
