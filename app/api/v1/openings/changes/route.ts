import { apiSuccessResponse } from "@/lib/platform/api/errors";
import {
  openingsErrorResponse,
  withOpeningsPartnerAuth,
} from "@/lib/openings/partner-auth";
import { listOpeningChanges } from "@/lib/openings/sync-feed";
import { markSyncSuccess } from "@/lib/openings/connection-service";
import { prisma } from "@/lib/prisma";

export async function GET(req: Request) {
  return withOpeningsPartnerAuth(req, "openings_read", async (ctx) => {
    try {
      const url = new URL(req.url);
      const cursorRaw = url.searchParams.get("cursor");
      const limit = Math.min(
        Number(url.searchParams.get("limit") ?? "50"),
        200,
      );
      const cursor =
        cursorRaw && cursorRaw.length > 0 ? BigInt(cursorRaw) : null;
      const page = await listOpeningChanges(
        ctx.organisationId,
        cursor,
        limit,
        prisma,
      );
      await markSyncSuccess(ctx.organisationId);
      return apiSuccessResponse(page);
    } catch (error) {
      return openingsErrorResponse(error);
    }
  });
}
