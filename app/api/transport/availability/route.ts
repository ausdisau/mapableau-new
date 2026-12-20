import { z } from "zod";

import { jsonError, jsonOk } from "@/lib/api/response";
import { requireApiAvailabilityUser } from "@/lib/transport/availability/route-helpers";
import {
  buildParticipantSnapshot,
  type Destination,
} from "@/lib/transport/availability/snapshot";
import { handleTransportRouteError } from "@/lib/transport/transport-route-handler";

export const dynamic = "force-dynamic";

const querySchema = z
  .object({
    placeId: z.string().trim().min(1).max(64).optional(),
    facilityId: z
      .string()
      .trim()
      .regex(/^\d{1,6}$/)
      .optional(),
    arriveAt: z.string().datetime({ offset: true }),
    wheelchairVehicle: z.enum(["0", "1"]).optional(),
  })
  .refine((value) => Boolean(value.placeId) !== Boolean(value.facilityId), {
    message: "Give either placeId or facilityId",
  });

/** A participant's parking and transport snapshot for one place and time. */
export async function GET(req: Request) {
  const user = await requireApiAvailabilityUser("participant");
  if (user instanceof Response) return user;

  const params = Object.fromEntries(new URL(req.url).searchParams);
  const parsed = querySchema.safeParse(params);
  if (!parsed.success) return jsonError("Choose a place and a time.", 400);

  const destination: Destination = parsed.data.placeId
    ? { kind: "place", placeId: parsed.data.placeId }
    : { kind: "car_park", facilityId: parsed.data.facilityId! };

  try {
    const snapshot = await buildParticipantSnapshot({
      participantId: user.id,
      destination,
      arriveAt: new Date(parsed.data.arriveAt),
      needs: {
        requiresWheelchairAccessible: parsed.data.wheelchairVehicle === "1",
      },
    });
    if (!snapshot.ok) {
      const status =
        snapshot.reason === "disabled" || snapshot.reason === "not_found"
          ? 404
          : 400;
      return jsonError(snapshot.message, status);
    }
    return jsonOk(snapshot);
  } catch (error) {
    return handleTransportRouteError(error);
  }
}
