import { z } from "zod";

import { requireApiSession } from "@/lib/api/auth-handler";
import { jsonError, jsonOk, zodErrorResponse } from "@/lib/api/response";
import { isConnectConferencingEnabled } from "@/lib/config/connect-conferencing";
import { allowConnectMutation } from "@/lib/connect/rate-limit";
import {
  ConnectSessionError,
  createSandboxSession,
} from "@/lib/connect/session-service";

const BodySchema = z.object({
  scenarioId: z.string().min(1),
  providerRegion: z.string().min(1).optional(),
});

export async function POST(req: Request) {
  if (!isConnectConferencingEnabled()) {
    return jsonError("Connect Conferencing is disabled", 404);
  }
  if (!allowConnectMutation(req, "create")) {
    return jsonError("Rate limit exceeded", 429);
  }

  const user = await requireApiSession();
  if (user instanceof Response) return user;

  const body = await req.json().catch(() => ({}));
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) return zodErrorResponse(parsed.error);

  try {
    const result = await createSandboxSession({
      actorUserId: user.id,
      scenarioId: parsed.data.scenarioId,
      providerRegion: parsed.data.providerRegion,
    });
    return jsonOk(result, 201);
  } catch (e) {
    if (e instanceof ConnectSessionError) {
      return jsonError(e.message, e.status);
    }
    const message = e instanceof Error ? e.message : "Session create failed";
    return jsonError(message, 400);
  }
}
