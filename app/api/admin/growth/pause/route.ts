import { NextResponse } from "next/server";

import { requireApiAdmin } from "@/lib/api/auth-handler";
import { growthFlagsConfig } from "@/lib/growth/config/flags";
import { appendGrowthAuditEvent } from "@/lib/growth/services/audit";

/**
 * Emergency pause is env-driven (MAPABLE_GROWTH_EMERGENCY_PAUSE).
 * This endpoint reports status and records an audit request to pause/resume;
 * operators must flip the runtime env to take effect.
 */
export async function GET() {
  const user = await requireApiAdmin();
  if (user instanceof Response) return user;

  return NextResponse.json({
    ok: true,
    emergencyPaused: growthFlagsConfig.isEmergencyPaused(),
    enabled: growthFlagsConfig.isEnabled(),
    livePublishEnabled: growthFlagsConfig.isLivePublishEnabled(),
    instructions:
      "Set MAPABLE_GROWTH_EMERGENCY_PAUSE=true in Vercel/runtime env to halt growth operations.",
  });
}

export async function POST(request: Request) {
  const user = await requireApiAdmin();
  if (user instanceof Response) return user;

  const body = (await request.json()) as { requestPause?: boolean };
  await appendGrowthAuditEvent({
    action: body.requestPause
      ? "growth.emergency_pause.requested"
      : "growth.emergency_pause.resume_requested",
    actorUserId: user.id,
    detail: {
      currentPause: growthFlagsConfig.isEmergencyPaused(),
      note: "Env flip required for effect",
    },
  });

  return NextResponse.json({
    ok: true,
    recorded: true,
    emergencyPaused: growthFlagsConfig.isEmergencyPaused(),
    message:
      "Audit recorded. Toggle MAPABLE_GROWTH_EMERGENCY_PAUSE in secure runtime settings.",
  });
}
