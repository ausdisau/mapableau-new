import { NextResponse } from "next/server";

import { cancelRuntimeJob } from "@/lib/agent-runtime/queue";
import { requireApiAdmin } from "@/lib/api/auth-handler";

export async function POST(request: Request) {
  const user = await requireApiAdmin();
  if (user instanceof Response) return user;

  const body = (await request.json()) as { jobId?: string };
  if (!body.jobId) {
    return NextResponse.json(
      { ok: false, error: "jobId required" },
      { status: 400 },
    );
  }

  const cancelled = cancelRuntimeJob({
    jobId: body.jobId,
    actor: `human:${user.id}`,
  });

  return NextResponse.json(
    { ok: cancelled, cancelled },
    { status: cancelled ? 200 : 404 },
  );
}
