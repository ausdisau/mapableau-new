import { requireApiSession } from "@/lib/api/auth-handler";
import { jsonError } from "@/lib/api/response";
import type { CurrentUser } from "@/lib/auth/current-user";
import { isTransportAvailabilityEnabled } from "@/lib/config/transport-availability";
import {
  canAccessOperatorTransport,
  canAccessParticipantTransport,
} from "@/lib/transport/transport-ui-access";

import { VehicleAvailabilityError } from "./vehicles";
import { VenueParkingError } from "./venue-parking";

/** Fail closed: a switched-off tool looks absent, as other flagged routes do. */
export function availabilityDisabledResponse(): Response | null {
  return isTransportAvailabilityEnabled() ? null : jsonError("Not found", 404);
}

export async function requireApiAvailabilityUser(
  audience: "participant" | "operator" | "any",
): Promise<CurrentUser | Response> {
  const disabled = availabilityDisabledResponse();
  if (disabled) return disabled;
  const user = await requireApiSession();
  if (user instanceof Response) return user;
  if (audience === "participant" && !canAccessParticipantTransport(user))
    return jsonError("Forbidden", 403);
  if (audience === "operator" && !canAccessOperatorTransport(user))
    return jsonError("Forbidden", 403);
  return user;
}

export function availabilityErrorResponse(error: unknown): Response | null {
  if (
    error instanceof VehicleAvailabilityError ||
    error instanceof VenueParkingError
  ) {
    return jsonError(error.message, error.status);
  }
  return null;
}
