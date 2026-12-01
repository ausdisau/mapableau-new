import { NextResponse } from "next/server";

import { decideScheduleRequest } from "@/lib/agent-runtime/schedule-requests";
import { getAgentRuntimeStore } from "@/lib/agent-runtime/store";
import { requireApiAdmin } from "@/lib/api/auth-handler";

export async function GET() {
  const user = await requireApiAdmin();
  if (user instanceof Response) return user;
  return NextResponse.json({
    ok: true,
    requests: getAgentRuntimeStore().scheduleRequests.slice().reverse(),
  });
}

export async function POST(request: Request) {
  const user = await requireApiAdmin();
  if (user instanceof Response) return user;

  const body = (await request.json()) as {
    requestId?: string;
    decision?: "approved" | "rejected";
  };

  if (!body.requestId || !body.decision) {
    return NextResponse.json(
      { ok: false, error: "requestId and decision required" },
      { status: 400 },
    );
  }

  const result = decideScheduleRequest({
    requestId: body.requestId,
    decision: body.decision,
    actor: `human:${user.id}`,
  });

  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
