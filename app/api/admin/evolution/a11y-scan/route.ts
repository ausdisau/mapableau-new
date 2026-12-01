import { NextResponse } from "next/server";

import { canTriggerAdminIngestion } from "@/lib/admin/cron-auth";
import { runEvolutionA11yScan } from "@/lib/evolution/jobs/a11y-scan";
import { runEvolutionCronJob } from "@/lib/evolution/jobs/run-cron-job";

export const maxDuration = 120;

export async function POST(request: Request) {
  const allowed = await canTriggerAdminIngestion(request);
  if (!allowed) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const outcome = await runEvolutionCronJob({
    jobKind: "a11y_scan",
    owner: "vercel-cron:a11y-scan",
    execute: () => runEvolutionA11yScan(),
  });

  if (!outcome.ok) {
    return NextResponse.json(
      { ok: false, error: outcome.error },
      { status: outcome.status },
    );
  }

  return NextResponse.json({ ok: true, leaseId: outcome.leaseId, ...outcome.result });
}
