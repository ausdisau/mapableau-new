import { requireApiSession } from "@/lib/api/auth-handler";
import { jsonError, jsonOk } from "@/lib/api/response";
import { serviceOpeningsConfig } from "@/lib/config/service-openings";
import { decideChangeProposal } from "@/lib/openings/booking-service";
import { z } from "zod";

const schema = z.object({
  accept: z.boolean(),
  note: z.string().max(2000).optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ bookingId: string }> },
) {
  if (!serviceOpeningsConfig.enabled) {
    return jsonError("Service openings are unavailable", 503);
  }
  const participant = await requireApiSession();
  if (participant instanceof Response) return participant;
  try {
    const { bookingId } = await context.params;
    const body = schema.parse(await req.json());
    const booking = await decideChangeProposal({
      participantId: participant.id,
      bookingId,
      accept: body.accept,
      note: body.note,
    });
    return jsonOk({ booking });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Change decision failed";
    return jsonError(message, 400);
  }
}
