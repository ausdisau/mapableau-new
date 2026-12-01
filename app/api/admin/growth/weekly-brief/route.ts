import { NextResponse } from "next/server";

import { canTriggerAdminIngestion } from "@/lib/admin/cron-auth";
import { runGrowthSeoAudit } from "@/lib/growth/evolution/seo-repair";
import { runGrowthWeeklyBrief } from "@/lib/growth/intelligence/weekly-brief";

export const maxDuration = 300;

export async function POST(request: Request) {
  const allowed = await canTriggerAdminIngestion(request);
  if (!allowed) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(request.url);
  const force = url.searchParams.get("force") === "1";
  const brief = await runGrowthWeeklyBrief({ force });
  const seo = await runGrowthSeoAudit({ force });

  return NextResponse.json(
    {
      ok: brief.ok && seo.ok,
      brief,
      seo: {
        ok: seo.ok,
        skipped: seo.skipped,
        findingCount: seo.findings.length,
        draftPrTitle: seo.draftPr?.title ?? null,
        message: seo.message,
      },
    },
    { status: brief.ok && seo.ok ? 200 : 500 },
  );
}
