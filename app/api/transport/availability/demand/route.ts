import { jsonOk } from "@/lib/api/response";
import { loadDemandSignal } from "@/lib/transport/availability/demand";
import { requireApiAvailabilityUser } from "@/lib/transport/availability/route-helpers";
import { requireProviderOrgId } from "@/lib/transport/transport-api-helpers";
import { handleTransportRouteError } from "@/lib/transport/transport-route-handler";

export const dynamic = "force-dynamic";

/** Aggregated, k-suppressed demand. Only staff of a transport organisation may read it. */
export async function GET(req: Request) {
  const user = await requireApiAvailabilityUser("operator");
  if (user instanceof Response) return user;
  try {
    await requireProviderOrgId(
      user,
      new URL(req.url).searchParams.get("organisationId"),
    );
    return jsonOk(await loadDemandSignal());
  } catch (error) {
    return handleTransportRouteError(error);
  }
}
