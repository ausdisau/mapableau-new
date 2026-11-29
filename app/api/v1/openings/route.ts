import { apiSuccessResponse } from "@/lib/platform/api/errors";
import {
  openingsErrorResponse,
  withOpeningsPartnerAuth,
} from "@/lib/openings/partner-auth";
import {
  listOrganisationOpenings,
  upsertOpening,
  withdrawOpening,
} from "@/lib/openings/openings-service";
import {
  openingUpsertSchema,
  openingWithdrawSchema,
} from "@/lib/openings/types";

export async function GET(req: Request) {
  return withOpeningsPartnerAuth(req, "openings_read", async (ctx) => {
    const openings = await listOrganisationOpenings(ctx.organisationId);
    return apiSuccessResponse({ openings });
  });
}

export async function PUT(req: Request) {
  return withOpeningsPartnerAuth(req, "openings_write", async (ctx) => {
    try {
      const body = openingUpsertSchema.parse(await req.json());
      const opening = await upsertOpening({
        organisationId: ctx.organisationId,
        data: body,
        sourceKind: "partner_api",
      });
      return apiSuccessResponse({ opening }, opening.duplicate ? 200 : 201);
    } catch (error) {
      return openingsErrorResponse(error);
    }
  });
}

export async function DELETE(req: Request) {
  return withOpeningsPartnerAuth(req, "openings_write", async (ctx) => {
    try {
      const body = openingWithdrawSchema.parse(await req.json());
      const opening = await withdrawOpening({
        organisationId: ctx.organisationId,
        externalId: body.externalId,
        revision: body.revision,
      });
      return apiSuccessResponse({ opening });
    } catch (error) {
      return openingsErrorResponse(error);
    }
  });
}
