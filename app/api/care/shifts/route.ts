import { randomUUID } from "crypto";

import { ZodError } from "zod";

import { requireApiAdmin, requireApiSession } from "@/lib/api/auth-handler";
import { getUserOrganisationIds } from "@/lib/api/organisation-scope";
import { jsonError, jsonOk, zodErrorResponse } from "@/lib/api/response";
import { isAdminRole } from "@/lib/auth/roles";
import {
  CareAllocationError,
  executeCareAllocationCommand,
  httpStatusForAllocationError,
} from "@/lib/care/allocation";
import { createCareShiftFromRequest } from "@/lib/care/care-shift-service";
import { prisma } from "@/lib/prisma";
import { createCareShiftSchema } from "@/lib/validation/care";

export async function GET() {
  const user = await requireApiSession();
  if (user instanceof Response) return user;

  let where: Record<string, unknown> = {};
  if (isAdminRole(user.primaryRole)) {
    where = {};
  } else if (user.primaryRole === "support_worker") {
    where = { workerProfile: { userId: user.id } };
  } else if (user.primaryRole === "provider_admin") {
    const orgIds = await getUserOrganisationIds(user.id);
    where = { organisationId: { in: orgIds } };
  } else {
    where = { participantId: user.id };
  }

  const shifts = await prisma.careShift.findMany({
    where,
    orderBy: { startAt: "desc" },
    take: 100,
  });
  return jsonOk({ shifts });
}

export async function POST(req: Request) {
  const user = await requireApiAdmin();
  if (user instanceof Response) return user;

  try {
    const parsed = createCareShiftSchema.parse(await req.json());
    // Create the occurrence unassigned; never set workerProfileId outside allocation.
    const shift = await createCareShiftFromRequest({
      careRequestId: parsed.careRequestId,
      organisationId: parsed.organisationId,
      startAt: new Date(parsed.startAt),
      endAt: new Date(parsed.endAt),
      location: parsed.location,
      createdById: user.id,
    });

    if (!parsed.workerProfileId) {
      return jsonOk({ shift }, 201);
    }

    const allocation = await executeCareAllocationCommand(user, {
      type: "confirm_allocation",
      careShiftId: shift.id,
      workerProfileId: parsed.workerProfileId,
      expectedShiftRevision: parsed.expectedShiftRevision ?? shift.revision,
      idempotencyKey: parsed.idempotencyKey ?? `create-shift-assign:${shift.id}:${randomUUID()}`,
      requiredCredentialTypes: parsed.requiredCredentialTypes ?? [],
      reason: "Admin shift create with allocation",
    });

    return jsonOk(
      {
        shift: allocation.shift ?? shift,
        reservationId: allocation.reservationId,
        workerAcceptanceStatus: allocation.shift?.workerAcceptanceStatus ?? "pending",
      },
      201,
    );
  } catch (e) {
    if (e instanceof ZodError) return zodErrorResponse(e);
    if (e instanceof CareAllocationError) {
      return jsonError(e.message, httpStatusForAllocationError(e.code));
    }
    return jsonError("Create failed", 500);
  }
}
