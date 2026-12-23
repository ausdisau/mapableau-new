import { z } from "zod";

import { requireApiSession } from "@/lib/api/auth-handler";
import { jsonError, jsonOk, zodErrorResponse } from "@/lib/api/response";
import { isConnectConferencingEnabled } from "@/lib/config/connect-conferencing";
import { allowConnectMutation } from "@/lib/connect/rate-limit";
import {
  admitParticipant,
  ConnectSessionError,
} from "@/lib/connect/session-service";

const BodySchema = z.object({
  targetUserId: z.string().min(1),
});

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(req: Request, context: RouteContext) {
  if (!isConnectConferencingEnabled()) {
    return jsonError("Connect Conferencing is disabled", 404);
  }
  if (!allowConnectMutation(req, "admit")) {
    return jsonError("Rate limit exceeded", 429);
  }

  const user = await requireApiSession();
  if (user instanceof Response) return user;

  const { id } = await context.params;
  const body = await req.json().catch(() => ({}));
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) return zodErrorResponse(parsed.error);

  try {
    // For sandbox, join counterpart seat first if actor is admitting themselves.
    const session = await admitParticipant({
      sessionId: id,
      actorUserId: user.id,
      targetUserId: parsed.data.targetUserId,
    });
    return jsonOk({ session });
  } catch (e) {
    if (e instanceof ConnectSessionError) {
      return jsonError(e.message, e.status);
    }
    return jsonError("Admit failed", 400);
  }
}
