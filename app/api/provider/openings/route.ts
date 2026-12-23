import { requireApiSession } from "@/lib/api/auth-handler";
import { getUserOrganisationIds } from "@/lib/api/organisation-scope";
import { jsonError, jsonOk } from "@/lib/api/response";
import { serviceOpeningsConfig } from "@/lib/config/service-openings";
import {
  listOrganisationOpenings,
  upsertOpening,
  withdrawOpening,
} from "@/lib/openings/openings-service";
import {
  openingUpsertSchema,
  openingWithdrawSchema,
} from "@/lib/openings/types";

export async function GET() {
  if (!serviceOpeningsConfig.enabled) {
    return jsonError("Service openings are unavailable", 503);
  }
  const user = await requireApiSession();
  if (user instanceof Response) return user;
  const orgIds = await getUserOrganisationIds(user.id);
  if (!orgIds[0]) return jsonError("No organisation", 403);
  const openings = await listOrganisationOpenings(orgIds[0]);
  return jsonOk({ openings });
}

export async function PUT(req: Request) {
  if (!serviceOpeningsConfig.enabled) {
    return jsonError("Service openings are unavailable", 503);
  }
  const user = await requireApiSession();
  if (user instanceof Response) return user;
  const orgIds = await getUserOrganisationIds(user.id);
  if (!orgIds[0]) return jsonError("No organisation", 403);
  try {
    const body = openingUpsertSchema.parse(await req.json());
    const opening = await upsertOpening({
      organisationId: orgIds[0],
      data: body,
      sourceKind: "manual_form",
    });
    return jsonOk({ opening });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Opening save failed";
    return jsonError(message, message === "STALE_REVISION" ? 409 : 400);
  }
}

export async function DELETE(req: Request) {
  if (!serviceOpeningsConfig.enabled) {
    return jsonError("Service openings are unavailable", 503);
  }
  const user = await requireApiSession();
  if (user instanceof Response) return user;
  const orgIds = await getUserOrganisationIds(user.id);
  if (!orgIds[0]) return jsonError("No organisation", 403);
  try {
    const body = openingWithdrawSchema.parse(await req.json());
    const opening = await withdrawOpening({
      organisationId: orgIds[0],
      externalId: body.externalId,
      revision: body.revision,
    });
    return jsonOk({ opening });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Opening withdraw failed";
    return jsonError(message, 400);
  }
}
