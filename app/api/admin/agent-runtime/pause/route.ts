import { NextResponse } from "next/server";

import { agentRuntimeFlagsConfig } from "@/lib/agent-runtime/config/flags";
import { getAgentRuntimeStore } from "@/lib/agent-runtime/store";
import { requireApiAdmin } from "@/lib/api/auth-handler";

export async function GET() {
  const user = await requireApiAdmin();
  if (user instanceof Response) return user;
  const store = getAgentRuntimeStore();
  return NextResponse.json({
    ok: true,
    emergencyPaused:
      store.emergencyPaused || agentRuntimeFlagsConfig.isEmergencyPaused(),
    envPause: agentRuntimeFlagsConfig.isEmergencyPaused(),
    storePause: store.emergencyPaused,
    instructions:
      "Set MAPABLE_AGENT_RUNTIME_EMERGENCY_PAUSE=true for durable env pause, or POST to toggle in-process pause.",
  });
}

export async function POST(request: Request) {
  const user = await requireApiAdmin();
  if (user instanceof Response) return user;

  const body = (await request.json()) as { pause?: boolean };
  const store = getAgentRuntimeStore();
  store.emergencyPaused = body.pause !== false;
  store.appendAudit({
    action: store.emergencyPaused
      ? "runtime.emergency_pause"
      : "runtime.emergency_resume",
    actor: `human:${user.id}`,
  });

  return NextResponse.json({
    ok: true,
    emergencyPaused: store.emergencyPaused,
    message: store.emergencyPaused
      ? "In-process emergency pause active"
      : "In-process pause cleared (env flag may still pause)",
  });
}
