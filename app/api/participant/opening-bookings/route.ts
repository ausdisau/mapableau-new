import { requireApiSession } from "@/lib/api/auth-handler";
import { jsonError, jsonOk } from "@/lib/api/response";
import { serviceOpeningsConfig } from "@/lib/config/service-openings";
import { requestOpeningBooking } from "@/lib/openings/booking-service";
import { requestOpeningBookingSchema } from "@/lib/openings/types";

export async function POST(req: Request) {
  if (!serviceOpeningsConfig.enabled) {
    return jsonError("Service openings are unavailable", 503);
  }
  const participant = await requireApiSession();
  if (participant instanceof Response) return participant;
  try {
    const body = requestOpeningBookingSchema.parse(await req.json());
    const booking = await requestOpeningBooking({
      participantId: participant.id,
      openingId: body.openingId,
      placeType: body.placeType,
      placeLabel: body.placeLabel,
      suburb: body.suburb,
      disclosure: body.disclosure,
      participantChoice: body.participantChoice,
    });
    return jsonOk({ booking }, 201);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Booking request failed";
    const status = message === "NO_CAPACITY" ? 409 : 400;
    return jsonError(message, status);
  }
}
