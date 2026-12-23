import { requireApiSession } from "@/lib/api/auth-handler";
import { jsonError, jsonOk } from "@/lib/api/response";
import { isConnectConferencingEnabled } from "@/lib/config/connect-conferencing";
import {
  ConnectSessionError,
  getConnectSession,
} from "@/lib/connect/session-service";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_req: Request, context: RouteContext) {
  if (!isConnectConferencingEnabled()) {
    return jsonError("Connect Conferencing is disabled", 404);
  }
  const user = await requireApiSession();
  if (user instanceof Response) return user;

  const { id } = await context.params;
  try {
    const session = await getConnectSession(id, user.id);
    return jsonOk({ session });
  } catch (e) {
    if (e instanceof ConnectSessionError) {
      return jsonError(e.message, e.status);
    }
    return jsonError("Failed to load session", 400);
  }
}
