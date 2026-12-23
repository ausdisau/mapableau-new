import { NextResponse } from "next/server";

import { requireApiAdmin } from "@/lib/api/auth-handler";
import {
  approveGrowthDraft,
  queueApprovedDraft,
} from "@/lib/growth/services/approval-service";

export async function POST(request: Request) {
  const user = await requireApiAdmin();
  if (user instanceof Response) return user;

  const body = (await request.json()) as {
    draftId?: string;
    action?: "approve" | "queue";
    authorisedMutation?: boolean;
  };

  if (!body.draftId || !body.action) {
    return NextResponse.json(
      { ok: false, error: "draftId and action required" },
      { status: 400 },
    );
  }

  if (body.action === "approve") {
    const result = await approveGrowthDraft({
      draftId: body.draftId,
      actorUserId: user.id,
    });
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  }

  if (body.action === "queue") {
    const result = await queueApprovedDraft({
      draftId: body.draftId,
      actorUserId: user.id,
      authorisedMutation: body.authorisedMutation === true,
    });
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  }

  return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
}
