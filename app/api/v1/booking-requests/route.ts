import { apiSuccessResponse } from "@/lib/platform/api/errors";
import {
  openingsErrorResponse,
  withOpeningsPartnerAuth,
} from "@/lib/openings/partner-auth";
import { listBookingRequestsForOrg } from "@/lib/openings/booking-service";

export async function GET(req: Request) {
  return withOpeningsPartnerAuth(req, "booking_requests_read", async (ctx) => {
    try {
      const requests = await listBookingRequestsForOrg(ctx.organisationId);
      return apiSuccessResponse({ requests });
    } catch (error) {
      return openingsErrorResponse(error);
    }
  });
}
