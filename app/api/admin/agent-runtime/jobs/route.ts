import { NextResponse } from "next/server";

import { enqueueRuntimeJob } from "@/lib/agent-runtime/queue";
import { getAgentRuntimeStore } from "@/lib/agent-runtime/store";
import { requireApiAdmin } from "@/lib/api/auth-handler";

export async function GET() {
  const user = await requireApiAdmin();
  if (user instanceof Response) return user;
  return NextResponse.json({
    ok: true,
    jobs: getAgentRuntimeStore().jobs.slice().reverse(),
  });
}

export async function POST(request: Request) {
  const user = await requireApiAdmin();
  if (user instanceof Response) return user;

  const body = (await request.json()) as {
    agentKey?: string;
    jobType?: string;
    idempotencyKey?: string;
    payload?: Record<string, unknown>;
  };

  if (!body.agentKey || !body.jobType || !body.idempotencyKey) {
    return NextResponse.json(
      { ok: false, error: "agentKey, jobType, idempotencyKey required" },
      { status: 400 },
    );
  }

  const result = enqueueRuntimeJob({
    agentKey: body.agentKey,
    jobType: body.jobType,
    idempotencyKey: body.idempotencyKey,
    payload: body.payload,
    actor: `human:${user.id}`,
  });

  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
