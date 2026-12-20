import { z } from "zod";

import { jsonError, jsonOk } from "@/lib/api/response";
import {
  availabilityErrorResponse,
  requireApiAvailabilityUser,
} from "@/lib/transport/availability/route-helpers";
import { publishVenueParking } from "@/lib/transport/availability/venue-parking";
import { handleTransportRouteError } from "@/lib/transport/transport-route-handler";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  placeId: z.string().trim().min(1).max(64),
  baysTotal: z.number().int(),
  baysFreeNow: z.number().int().nullable().optional(),
  dropOffAvailable: z.boolean().nullable().optional(),
});

/**
 * A venue's owner publishes its accessible parking. Ownership (venue profile
 * owner or approved claim) is checked in the service, not inferred from role.
 */
export async function POST(req: Request) {
  const user = await requireApiAvailabilityUser("any");
  if (user instanceof Response) return user;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return jsonError("Enter the number of accessible bays.", 400);
  try {
    const facts = await publishVenueParking(user.id, parsed.data);
    return jsonOk({ facts }, 201);
  } catch (error) {
    return availabilityErrorResponse(error) ?? handleTransportRouteError(error);
  }
}
