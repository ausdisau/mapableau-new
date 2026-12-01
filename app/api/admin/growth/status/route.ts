import { NextResponse } from "next/server";

import { requireApiAdmin } from "@/lib/api/auth-handler";
import { getGrowthDashboardStatus } from "@/lib/growth/services/status";

export async function GET() {
  const user = await requireApiAdmin();
  if (user instanceof Response) return user;

  const status = await getGrowthDashboardStatus();
  return NextResponse.json({ ok: true, status });
}
