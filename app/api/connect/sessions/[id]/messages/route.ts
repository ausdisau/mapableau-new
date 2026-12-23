import { z } from "zod";

import { requireApiSession } from "@/lib/api/auth-handler";
import { jsonError, jsonOk, zodErrorResponse } from "@/lib/api/response";
import { isConnectConferencingEnabled } from "@/lib/config/connect-conferencing";
import { allowConnectMutation } from "@/lib/connect/rate-limit";
import {
  ConnectSessionError,
  listSessionChatMessages,
  postSessionChatMessage,
} from "@/lib/connect/session-service";

const BodySchema = z.object({
  body: z.string().min(1).max(2000),
  viaAac: z.boolean().optional(),
});

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_req: Request, context: RouteContext) {
  if (!isConnectConferencingEnabled()) {
    return jsonError("Connect Conferencing is disabled", 404);
  }
  const user = await requireApiSession();
  if (user instanceof Response) return user;

  const { id } = await context.params;
  try {
    const messages = await listSessionChatMessages(id, user.id);
    return jsonOk({ messages });
  } catch (e) {
    if (e instanceof ConnectSessionError) {
      return jsonError(e.message, e.status);
    }
    return jsonError("Failed to list messages", 400);
  }
}

export async function POST(req: Request, context: RouteContext) {
  if (!isConnectConferencingEnabled()) {
    return jsonError("Connect Conferencing is disabled", 404);
  }
  if (!allowConnectMutation(req, "messages")) {
    return jsonError("Rate limit exceeded", 429);
  }

  const user = await requireApiSession();
  if (user instanceof Response) return user;

  const { id } = await context.params;
  const body = await req.json().catch(() => ({}));
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) return zodErrorResponse(parsed.error);

  try {
    const message = await postSessionChatMessage({
      sessionId: id,
      actorUserId: user.id,
      body: parsed.data.body,
      viaAac: parsed.data.viaAac,
    });
    return jsonOk({ message }, 201);
  } catch (e) {
    if (e instanceof ConnectSessionError) {
      return jsonError(e.message, e.status);
    }
    return jsonError("Failed to send message", 400);
  }
}
