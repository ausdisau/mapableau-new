import { requireApiSession } from "@/lib/api/auth-handler";
import { jsonError, jsonOk } from "@/lib/api/response";
import { isConnectConferencingEnabled } from "@/lib/config/connect-conferencing";
import { allowConnectMutation } from "@/lib/connect/rate-limit";
import {
  ConnectSessionError,
  revokeSessionConsentAndTerminate,
} from "@/lib/connect/session-service";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(req: Request, context: RouteContext) {
  if (!isConnectConferencingEnabled()) {
    return jsonError("Connect Conferencing is disabled", 404);
  }
  if (!allowConnectMutation(req, "consent_revoke")) {
    return jsonError("Rate limit exceeded", 429);
  }

  const user = await requireApiSession();
  if (user instanceof Response) return user;

  const { id } = await context.params;
  try {
    const session = await revokeSessionConsentAndTerminate({
      sessionId: id,
      actorUserId: user.id,
    });
    return jsonOk({ session, terminated: true });
  } catch (e) {
    if (e instanceof ConnectSessionError) {
      return jsonError(e.message, e.status);
    }
    return jsonError("Consent revoke failed", 400);
  }
}
