import { requireApiPermission } from "@/lib/api/auth-handler";
import { jsonError, jsonOk } from "@/lib/api/response";
import {
  CareAllocationError,
  httpStatusForAllocationError,
} from "@/lib/care/allocation";
import { careShiftCheckIn } from "@/lib/care/care-shift-service";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ shiftId: string }> },
) {
  const user = await requireApiPermission("care:shift:work");
  if (user instanceof Response) return user;
  const { shiftId } = await params;
  const body = (await req.json().catch(() => ({}))) as {
    idempotencyKey?: string;
    deviceRecordedAt?: string;
    latPlaceholder?: number;
    lngPlaceholder?: number;
  };
  try {
    const shift = await careShiftCheckIn(shiftId, user, {
      idempotencyKey: body.idempotencyKey,
      deviceRecordedAt: body.deviceRecordedAt
        ? new Date(body.deviceRecordedAt)
        : undefined,
      latPlaceholder: body.latPlaceholder,
      lngPlaceholder: body.lngPlaceholder,
    });
    return jsonOk({ shift });
  } catch (error) {
    if (error instanceof CareAllocationError) {
      return jsonError(error.message, httpStatusForAllocationError(error.code));
    }
    throw error;
  }
}
