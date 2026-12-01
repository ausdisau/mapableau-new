import { NextResponse } from "next/server";

import { canTriggerAdminIngestion } from "@/lib/admin/cron-auth";
import { growthFlagsConfig } from "@/lib/growth/config/flags";
import { runGrowthDailyIngest } from "@/lib/growth/ingestion/daily-ingest";

export const maxDuration = 300;

export async function POST(request: Request) {
  const allowed = await canTriggerAdminIngestion(request);
  if (!allowed) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  if (
    !growthFlagsConfig.isEnabled() &&
    !growthFlagsConfig.isCronEnabled()
  ) {
    // Cron may hit this path while flags are off — return honest skip.
    const skipped = await runGrowthDailyIngest();
    return NextResponse.json(skipped);
  }

  const url = new URL(request.url);
  const force = url.searchParams.get("force") === "1";
  const result = await runGrowthDailyIngest({ force });
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
