import type { ApiScope } from "@prisma/client";

import { apiErrorResponse } from "@/lib/platform/api/errors";
import {
  withV1Auth,
  type V1HandlerContext,
} from "@/lib/platform/api/v1-handler";
import { serviceOpeningsConfig } from "@/lib/config/service-openings";

export type OrgScopedV1Context = V1HandlerContext & {
  organisationId: string;
};

/**
 * Partner openings routes are organisation-scoped (not participant-scoped).
 * The API client must be bound to an organisationId.
 */
export async function withOpeningsPartnerAuth(
  req: Request,
  requiredScope: ApiScope,
  handler: (ctx: OrgScopedV1Context) => Promise<Response>,
): Promise<Response> {
  if (!serviceOpeningsConfig.enabled) {
    return apiErrorResponse(
      "platform_disabled",
      "Service openings are disabled",
      503,
    );
  }

  return withV1Auth(req, { requiredScope }, async (ctx) => {
    const organisationId = ctx.client.organisationId;
    if (!organisationId) {
      return apiErrorResponse(
        "forbidden",
        "API client is not bound to an organisation",
        403,
      );
    }
    return handler({ ...ctx, organisationId });
  });
}

export function openingsErrorResponse(error: unknown): Response {
  const message = error instanceof Error ? error.message : "UNKNOWN_ERROR";
  const map: Record<string, { code: Parameters<typeof apiErrorResponse>[0]; status: number }> = {
    SERVICE_OPENINGS_DISABLED: { code: "platform_disabled", status: 503 },
    STALE_REVISION: { code: "validation_error", status: 409 },
    OPENING_ALREADY_EXPIRED: { code: "validation_error", status: 400 },
    INVALID_WINDOW: { code: "validation_error", status: 400 },
    REMAINING_EXCEEDS_TOTAL: { code: "validation_error", status: 400 },
    OPENING_NOT_FOUND: { code: "not_found", status: 404 },
    NO_CAPACITY: { code: "validation_error", status: 409 },
    BOOKING_NOT_FOUND: { code: "not_found", status: 404 },
    SHARING_PERMISSION_REVOKED: { code: "forbidden", status: 403 },
    INVALID_STATUS_FOR_ACCEPT: { code: "validation_error", status: 409 },
    PLACE_TYPE_NOT_SUPPORTED: { code: "validation_error", status: 400 },
    NO_PENDING_PROPOSAL: { code: "validation_error", status: 409 },
  };
  const mapped = map[message] ?? {
    code: "validation_error" as const,
    status: 400,
  };
  return apiErrorResponse(mapped.code, message, mapped.status);
}
