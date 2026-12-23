import { apiSuccessResponse } from "@/lib/platform/api/errors";
import {
  openingsErrorResponse,
  withOpeningsPartnerAuth,
} from "@/lib/openings/partner-auth";
import { applyPartnerBookingResponse } from "@/lib/openings/booking-service";
import { partnerBookingResponseSchema } from "@/lib/openings/types";

export async function POST(
  req: Request,
  context: { params: Promise<{ bookingId: string }> },
) {
  return withOpeningsPartnerAuth(
    req,
    "booking_responses_write",
    async (ctx) => {
      try {
        const { bookingId } = await context.params;
        const response = partnerBookingResponseSchema.parse(await req.json());
        const booking = await applyPartnerBookingResponse({
          organisationId: ctx.organisationId,
          bookingId,
          response,
        });
        return apiSuccessResponse({ booking });
      } catch (error) {
        return openingsErrorResponse(error);
      }
    },
  );
}
