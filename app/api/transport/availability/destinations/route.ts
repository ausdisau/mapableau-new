import { jsonOk } from "@/lib/api/response";
import { requireApiAvailabilityUser } from "@/lib/transport/availability/route-helpers";
import { searchDestinations } from "@/lib/transport/availability/snapshot";
import { handleTransportRouteError } from "@/lib/transport/transport-route-handler";

export const dynamic = "force-dynamic";

/** Places a participant can check: MapAble venues, and TfNSW car parks when live. */
export async function GET(req: Request) {
  const user = await requireApiAvailabilityUser("participant");
  if (user instanceof Response) return user;
  const q = new URL(req.url).searchParams.get("q") ?? "";
  try {
    return jsonOk({ options: await searchDestinations(q) });
  } catch (error) {
    return handleTransportRouteError(error);
  }
}
