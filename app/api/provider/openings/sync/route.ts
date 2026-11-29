import { requireApiSession } from "@/lib/api/auth-handler";
import { getUserOrganisationIds } from "@/lib/api/organisation-scope";
import { jsonError, jsonOk } from "@/lib/api/response";
import { serviceOpeningsConfig } from "@/lib/config/service-openings";
import {
  confirmBookingAsStaff,
  listBookingRequestsForOrg,
} from "@/lib/openings/booking-service";
import { getConnectionHealth } from "@/lib/openings/connection-service";
import { z } from "zod";

export async function GET() {
  if (!serviceOpeningsConfig.enabled) {
    return jsonError("Service openings are unavailable", 503);
  }
  const user = await requireApiSession();
  if (user instanceof Response) return user;
  const orgIds = await getUserOrganisationIds(user.id);
  if (!orgIds[0]) return jsonError("No organisation", 403);
  const health = await getConnectionHealth(orgIds[0]);
  const attention = await listBookingRequestsForOrg(orgIds[0]);
  return jsonOk({
    connection: {
      mode: health.mode,
      lastSuccessfulSyncAt: health.lastSuccessfulSyncAt?.toISOString() ?? null,
      lastRejectedUpdateAt: health.lastRejectedUpdateAt?.toISOString() ?? null,
      lastRejectedReason: health.lastRejectedReason,
      bookingsNeedingAttention: health.bookingsNeedingAttention,
    },
    bookingsNeedingAttention: attention.filter((b) =>
      [
        "awaiting_source_confirmation",
        "change_proposed",
        "interrupted",
      ].includes(b.status),
    ),
  });
}

const staffConfirmSchema = z.object({
  bookingId: z.string().min(1),
  externalReference: z.string().min(1),
});

export async function POST(req: Request) {
  if (!serviceOpeningsConfig.enabled) {
    return jsonError("Service openings are unavailable", 503);
  }
  const user = await requireApiSession();
  if (user instanceof Response) return user;
  const orgIds = await getUserOrganisationIds(user.id);
  if (!orgIds[0]) return jsonError("No organisation", 403);
  try {
    const body = staffConfirmSchema.parse(await req.json());
    const booking = await confirmBookingAsStaff({
      organisationId: orgIds[0],
      bookingId: body.bookingId,
      externalReference: body.externalReference,
      actorUserId: user.id,
    });
    return jsonOk({ booking });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Staff confirm failed";
    return jsonError(message, 400);
  }
}
