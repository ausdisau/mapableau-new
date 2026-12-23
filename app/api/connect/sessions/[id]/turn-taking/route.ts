import { z } from "zod";

import { requireApiSession } from "@/lib/api/auth-handler";
import { jsonError, jsonOk, zodErrorResponse } from "@/lib/api/response";
import { isConnectConferencingEnabled } from "@/lib/config/connect-conferencing";
import { allowConnectMutation } from "@/lib/connect/rate-limit";
import {
  ConnectSessionError,
  updateTurnTaking,
} from "@/lib/connect/session-service";

const BodySchema = z.object({
  turnTakingSeconds: z.number().int().min(30).max(600),
  responseTimeSeconds: z.number().int().min(30).max(900),
});

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(req: Request, context: RouteContext) {
  if (!isConnectConferencingEnabled()) {
    return jsonError("Connect Conferencing is disabled", 404);
  }
  if (!allowConnectMutation(req, "turn_taking")) {
    return jsonError("Rate limit exceeded", 429);
  }

  const user = await requireApiSession();
  if (user instanceof Response) return user;

  const { id } = await context.params;
  const body = await req.json().catch(() => ({}));
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) return zodErrorResponse(parsed.error);

  try {
    const session = await updateTurnTaking({
      sessionId: id,
      actorUserId: user.id,
      turnTakingSeconds: parsed.data.turnTakingSeconds,
      responseTimeSeconds: parsed.data.responseTimeSeconds,
    });
    return jsonOk({ session });
  } catch (e) {
    if (e instanceof ConnectSessionError) {
      return jsonError(e.message, e.status);
    }
    return jsonError("Turn-taking update failed", 400);
  }
}
