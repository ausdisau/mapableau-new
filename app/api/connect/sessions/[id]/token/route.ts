import { z } from "zod";

import { requireApiSession } from "@/lib/api/auth-handler";
import { jsonError, jsonOk, zodErrorResponse } from "@/lib/api/response";
import { isConnectConferencingEnabled } from "@/lib/config/connect-conferencing";
import { CONNECT_PARTICIPANT_ROLES } from "@/lib/connect/types";
import { allowConnectTokenMint } from "@/lib/connect/rate-limit";
import {
  ConnectSessionError,
  issueConnectAccessToken,
} from "@/lib/connect/session-service";

const BodySchema = z.object({
  role: z.enum(CONNECT_PARTICIPANT_ROLES).optional(),
});

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(req: Request, context: RouteContext) {
  if (!isConnectConferencingEnabled()) {
    return jsonError("Connect Conferencing is disabled", 404);
  }
  if (!allowConnectTokenMint(req)) {
    return jsonError("Rate limit exceeded", 429);
  }

  const user = await requireApiSession();
  if (user instanceof Response) return user;

  const { id } = await context.params;
  const body = await req.json().catch(() => ({}));
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) return zodErrorResponse(parsed.error);

  try {
    const token = await issueConnectAccessToken({
      sessionId: id,
      actorUserId: user.id,
      role: parsed.data.role,
    });
    return jsonOk({ token });
  } catch (e) {
    if (e instanceof ConnectSessionError) {
      return jsonError(e.message, e.status);
    }
    return jsonError("Token issue failed", 400);
  }
}
