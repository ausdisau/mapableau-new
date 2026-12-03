import { ZodError, z } from "zod";

import { requireApiSession } from "@/lib/api/auth-handler";
import { jsonError, jsonOk, zodErrorResponse } from "@/lib/api/response";
import {
  CareAllocationError,
  httpStatusForAllocationError,
} from "@/lib/care/allocation";
import { workerAcceptShiftOffer } from "@/lib/care/shift-offer-service";

const acceptBodySchema = z.object({
  idempotencyKey: z.string().min(8).max(128),
  expectedShiftRevision: z.number().int().positive().optional(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ offerId: string }> },
) {
  const worker = await requireApiSession();
  if (worker instanceof Response) return worker;
  try {
    const { offerId } = await params;
    const body = acceptBodySchema.parse(await request.json().catch(() => ({})));
    return jsonOk(
      await workerAcceptShiftOffer({
        offerId,
        workerUserId: worker.id,
        actor: worker,
        idempotencyKey: body.idempotencyKey,
        expectedShiftRevision: body.expectedShiftRevision,
      }),
    );
  } catch (e) {
    if (e instanceof ZodError) return zodErrorResponse(e);
    if (e instanceof CareAllocationError) {
      return jsonError(e.message, httpStatusForAllocationError(e.code));
    }
    return jsonError("Offer is unavailable or already used", 409);
  }
}
