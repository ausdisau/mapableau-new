import { NextResponse } from "next/server";

import { canTriggerAdminIngestion } from "@/lib/admin/cron-auth";
import { agentRuntimeFlagsConfig } from "@/lib/agent-runtime/config/flags";
import { runAgentRuntimeHeartbeat } from "@/lib/agent-runtime/heartbeat";

export const maxDuration = 300;

export async function POST(request: Request) {
  const allowed = await canTriggerAdminIngestion(request);
  if (!allowed) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(request.url);
  const force = url.searchParams.get("force") === "1";

  if (
    !force &&
    !agentRuntimeFlagsConfig.isCronEnabled() &&
    !agentRuntimeFlagsConfig.isEnabled()
  ) {
    const skipped = await runAgentRuntimeHeartbeat({ force: false });
    return NextResponse.json(skipped);
  }

  const result = await runAgentRuntimeHeartbeat({ force });
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
