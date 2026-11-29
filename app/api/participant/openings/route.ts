import { requireApiSession } from "@/lib/api/auth-handler";
import { jsonError, jsonOk } from "@/lib/api/response";
import { serviceOpeningsConfig } from "@/lib/config/service-openings";
import {
  compareOpenings,
  discoverOpenings,
} from "@/lib/openings/discovery-service";
import { discoverOpeningsSchema } from "@/lib/openings/types";

export async function GET(req: Request) {
  if (!serviceOpeningsConfig.enabled) {
    return jsonError("Service openings are unavailable", 503);
  }
  const participant = await requireApiSession();
  if (participant instanceof Response) return participant;
  try {
    const url = new URL(req.url);
    const parsed = discoverOpeningsSchema.parse({
      serviceType: url.searchParams.get("serviceType") ?? undefined,
      placeType: url.searchParams.get("placeType") ?? undefined,
      suburb: url.searchParams.get("suburb") ?? undefined,
      crossDistrict: url.searchParams.get("crossDistrict") !== "false",
      windowStart: url.searchParams.get("windowStart") ?? undefined,
      windowEnd: url.searchParams.get("windowEnd") ?? undefined,
      travelBufferMinutes: url.searchParams.get("travelBufferMinutes")
        ? Number(url.searchParams.get("travelBufferMinutes"))
        : undefined,
    });
    const openings = await discoverOpenings({
      participantId: participant.id,
      serviceType: parsed.serviceType,
      placeType: parsed.placeType,
      suburb: parsed.suburb,
      crossDistrict: parsed.crossDistrict,
      windowStart: parsed.windowStart
        ? new Date(parsed.windowStart)
        : undefined,
      windowEnd: parsed.windowEnd ? new Date(parsed.windowEnd) : undefined,
      travelBufferMinutes: parsed.travelBufferMinutes,
    });
    return jsonOk({
      openings,
      comparison: compareOpenings(openings),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Openings search failed";
    return jsonError(message, 400);
  }
}
