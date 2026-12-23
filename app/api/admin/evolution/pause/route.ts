import { NextResponse } from "next/server";
import { z } from "zod";

import { withAuthorization } from "@/lib/auth/withAuthorization";
import { setEvolutionPaused } from "@/lib/evolution/jobs/control-state";

const BodySchema = z.object({
  paused: z.boolean(),
  reason: z.string().max(500).optional(),
});

export const POST = withAuthorization(
  { roles: ["ADMIN"] },
  async (request, _ctx, user) => {
    const json = await request.json().catch(() => null);
    const parsed = BodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "INVALID_BODY" }, { status: 400 });
    }

    const state = await setEvolutionPaused({
      paused: parsed.data.paused,
      reason: parsed.data.reason,
      userId: user.id,
    });

    return NextResponse.json({
      ok: true,
      paused: state.paused,
      pauseReason: state.pauseReason,
      pausedAt: state.pausedAt,
    });
  },
);
