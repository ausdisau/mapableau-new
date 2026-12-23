import { NextResponse } from "next/server";

import { withAuthorization } from "@/lib/auth/withAuthorization";
import { evolutionConfig } from "@/lib/config/evolution";
import { getEvolutionControlState } from "@/lib/evolution/jobs/control-state";
import { prisma } from "@/lib/prisma";

export const GET = withAuthorization({ roles: ["ADMIN"] }, async () => {
  const control = await getEvolutionControlState();

  const [jobs, findings, repairs, lessons] = await Promise.all([
    prisma.evolutionJobLease.findMany({
      orderBy: { updatedAt: "desc" },
      take: 20,
    }),
    prisma.evolutionFinding.findMany({
      orderBy: { updatedAt: "desc" },
      take: 20,
      include: { hypotheses: true },
    }),
    prisma.evolutionRepairRun.findMany({
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    prisma.evolutionLesson.findMany({
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
  ]);

  const lastSuccessByKind: Record<string, string | null> = {};
  for (const kind of [
    "aggregate",
    "investigate",
    "a11y_scan",
    "repair",
    "consolidate",
  ] as const) {
    const row = jobs.find((j) => j.jobKind === kind && j.status === "succeeded");
    lastSuccessByKind[kind] = row?.finishedAt?.toISOString() ?? null;
  }

  return NextResponse.json({
    ok: true,
    flags: {
      enabled: evolutionConfig.enabled,
      pausedEnv: evolutionConfig.paused,
      pausedDb: control.paused,
      telemetryLive: evolutionConfig.telemetryLive,
      investigationEnabled: evolutionConfig.investigationEnabled,
      repairEnabled: evolutionConfig.repairEnabled,
      autonomousRelease: evolutionConfig.autonomousRelease,
      repairBudgetUnits: evolutionConfig.repairBudgetUnits,
      repairTimeoutSeconds: evolutionConfig.repairTimeoutSeconds,
    },
    control,
    lastSuccessByKind,
    jobs,
    findings,
    repairs,
    lessons,
  });
});
