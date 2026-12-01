import { NextResponse } from "next/server";

import { canTriggerAdminIngestion } from "@/lib/admin/cron-auth";
import { runEvolutionAggregation } from "@/lib/evolution/jobs/aggregate";
import { runEvolutionCronJob } from "@/lib/evolution/jobs/run-cron-job";

export const maxDuration = 120;

export async function POST(request: Request) {
  const allowed = await canTriggerAdminIngestion(request);
  if (!allowed) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const outcome = await runEvolutionCronJob({
    jobKind: "aggregate",
    owner: "vercel-cron:aggregate",
    execute: () => runEvolutionAggregation({ module: "search" }),
  });

  if (!outcome.ok) {
    return NextResponse.json(
      { ok: false, error: outcome.error },
      { status: outcome.status },
    );
  }

  return NextResponse.json({ ok: true, leaseId: outcome.leaseId, ...outcome.result });
}
