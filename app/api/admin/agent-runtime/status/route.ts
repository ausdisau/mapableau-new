import { NextResponse } from "next/server";

import { getAgentRuntimeDashboardStatus } from "@/lib/agent-runtime/status";
import { requireApiAdmin } from "@/lib/api/auth-handler";

export async function GET() {
  const user = await requireApiAdmin();
  if (user instanceof Response) return user;
  return NextResponse.json({
    ok: true,
    status: getAgentRuntimeDashboardStatus(),
  });
}
