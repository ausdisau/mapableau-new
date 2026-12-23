import { NextResponse } from "next/server";

import { canTriggerAdminIngestion } from "@/lib/admin/cron-auth";
import { runEvolutionInvestigation } from "@/lib/evolution/agent/investigate";
import { runEvolutionCronJob } from "@/lib/evolution/jobs/run-cron-job";

export const maxDuration = 180;

export async function POST(request: Request) {
  const allowed = await canTriggerAdminIngestion(request);
  if (!allowed) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const outcome = await runEvolutionCronJob({
    jobKind: "investigate",
    owner: "vercel-cron:investigate",
    execute: () => runEvolutionInvestigation(),
  });

  if (!outcome.ok) {
    return NextResponse.json(
      { ok: false, error: outcome.error },
      { status: outcome.status },
    );
  }

  return NextResponse.json({ ok: true, leaseId: outcome.leaseId, ...outcome.result });
}
