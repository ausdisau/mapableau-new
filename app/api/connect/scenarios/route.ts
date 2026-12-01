import { requireApiSession } from "@/lib/api/auth-handler";
import { jsonError, jsonOk } from "@/lib/api/response";
import { isConnectConferencingEnabled } from "@/lib/config/connect-conferencing";
import { CONNECT_SANDBOX_SCENARIOS } from "@/lib/connect/sandbox/scenarios";

export async function GET() {
  if (!isConnectConferencingEnabled()) {
    return jsonError("Connect Conferencing is disabled", 404);
  }
  const user = await requireApiSession();
  if (user instanceof Response) return user;

  return jsonOk({
    scenarios: CONNECT_SANDBOX_SCENARIOS,
    notice:
      "Synthetic consultation scenarios only — no real clinical records or live patients.",
  });
}
