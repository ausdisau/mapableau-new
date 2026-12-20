import { z } from "zod";

import { jsonError, jsonOk } from "@/lib/api/response";
import { hasPermission } from "@/lib/auth/permissions";
import {
  availabilityErrorResponse,
  requireApiAvailabilityUser,
} from "@/lib/transport/availability/route-helpers";
import {
  listOrganisationVehicles,
  publishVehicleWindow,
  withdrawVehicleWindow,
} from "@/lib/transport/availability/vehicles";
import { requireProviderOrgId } from "@/lib/transport/transport-api-helpers";
import { handleTransportRouteError } from "@/lib/transport/transport-route-handler";

export const dynamic = "force-dynamic";

const publishSchema = z.object({
  organisationId: z.string().trim().min(1).max(64),
  vehicleId: z.string().trim().min(1).max(64),
  startAt: z.string().datetime({ offset: true }),
  endAt: z.string().datetime({ offset: true }),
  available: z.boolean(),
});

async function requireOrgManager() {
  const user = await requireApiAvailabilityUser("operator");
  if (user instanceof Response) return user;
  if (
    !hasPermission(user.primaryRole, "transport:manage:org") &&
    !hasPermission(user.primaryRole, "transport:manage:any")
  ) {
    return jsonError("Forbidden", 403);
  }
  return user;
}

export async function GET(req: Request) {
  const user = await requireApiAvailabilityUser("operator");
  if (user instanceof Response) return user;
  try {
    const orgId = await requireProviderOrgId(
      user,
      new URL(req.url).searchParams.get("organisationId"),
    );
    return jsonOk({
      organisationId: orgId,
      vehicles: await listOrganisationVehicles(orgId),
    });
  } catch (error) {
    return handleTransportRouteError(error);
  }
}

/** Publish a free or out-of-service window for one of your organisation's vehicles. */
export async function POST(req: Request) {
  const user = await requireOrgManager();
  if (user instanceof Response) return user;
  const parsed = publishSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return jsonError("Choose a vehicle, a start and an end time.", 400);
  try {
    const orgId = await requireProviderOrgId(user, parsed.data.organisationId);
    const window = await publishVehicleWindow(orgId, parsed.data);
    return jsonOk({ window }, window.replayed ? 200 : 201);
  } catch (error) {
    return availabilityErrorResponse(error) ?? handleTransportRouteError(error);
  }
}

export async function DELETE(req: Request) {
  const user = await requireOrgManager();
  if (user instanceof Response) return user;
  const params = new URL(req.url).searchParams;
  const windowId = params.get("windowId");
  if (!windowId) return jsonError("windowId required", 400);
  try {
    const orgId = await requireProviderOrgId(
      user,
      params.get("organisationId"),
    );
    await withdrawVehicleWindow(orgId, windowId);
    return jsonOk({ withdrawn: true });
  } catch (error) {
    return availabilityErrorResponse(error) ?? handleTransportRouteError(error);
  }
}
