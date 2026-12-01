import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";

import { isEvolutionPaused } from "./control-state";

/**
 * Weekly knowledge consolidation — capture lessons from failed/successful runs.
 */
export async function runEvolutionConsolidation(): Promise<{
  lessonsCreated: number;
  skippedReason?: string;
}> {
  if (await isEvolutionPaused()) {
    return { lessonsCreated: 0, skippedReason: "paused" };
  }

  const since = new Date(Date.now() - 7 * 86400_000);
  const runs = await prisma.evolutionRepairRun.findMany({
    where: { createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  let lessonsCreated = 0;
  for (const run of runs) {
    if (!run.lessonLearned && run.status === "succeeded") continue;
    const summary =
      run.lessonLearned ??
      `Repair run ${run.id} ended with status ${run.status}`;
    await prisma.evolutionLesson.create({
      data: {
        topic: run.status,
        summary,
        sourceRunId: run.id,
        payloadJson: {
          denialReason: run.denialReason,
          branchName: run.branchName,
          draftPrUrl: run.draftPrUrl,
        } as Prisma.InputJsonValue,
      },
    });
    lessonsCreated += 1;
  }

  // Also note investigation skips / escalations.
  const escalated = await prisma.evolutionFinding.count({
    where: { status: "escalated", updatedAt: { gte: since } },
  });
  if (escalated > 0) {
    await prisma.evolutionLesson.create({
      data: {
        topic: "governance",
        summary: `${escalated} findings escalated for human accountability this week`,
        payloadJson: { escalated } as Prisma.InputJsonValue,
      },
    });
    lessonsCreated += 1;
  }

  return { lessonsCreated };
}
