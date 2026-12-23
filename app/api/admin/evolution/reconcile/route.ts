import { NextResponse } from "next/server";

import { canTriggerAdminIngestion } from "@/lib/admin/cron-auth";
import { listMissedEvolutionRuns } from "@/lib/evolution/jobs/leases";

export const maxDuration = 60;

export async function POST(request: Request) {
  const allowed = await canTriggerAdminIngestion(request);
  if (!allowed) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const since = new Date(Date.now() - 48 * 3600_000);
  const kinds = ["aggregate", "investigate", "a11y_scan", "consolidate"] as const;
  const missed = [];
  for (const jobKind of kinds) {
    const rows = await listMissedEvolutionRuns({ jobKind, since });
    missed.push(...rows.map((r) => ({
      id: r.id,
      jobKind: r.jobKind,
      status: r.status,
      idempotencyKey: r.idempotencyKey,
      lastError: r.lastError,
    })));
  }

  return NextResponse.json({
    ok: true,
    missedCount: missed.length,
    missed,
    alert: missed.length > 0 ? "EVOLUTION_MISSED_RUNS" : null,
  });
}
