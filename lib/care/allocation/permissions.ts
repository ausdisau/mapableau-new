import type { CareShift } from "@prisma/client";

import type { CurrentUser } from "@/lib/auth/current-user";
import { isAdminRole } from "@/lib/auth/roles";
import {
  assertProviderOrgAccess,
  assertWorkerAssignedToShift,
  CareAccessError,
} from "@/lib/care/access-control";
import type { CareAllocationCommandType } from "@/lib/care/allocation/commands";
import { CareAllocationError } from "@/lib/care/allocation/errors";
import { prisma } from "@/lib/prisma";

function toAllocationError(error: unknown): never {
  if (error instanceof CareAccessError) {
    throw new CareAllocationError(error.message, "FORBIDDEN");
  }
  throw error;
}

/**
 * Action-specific Care allocation permissions.
 * Actor identity and organisational authority come from authenticated context only.
 */
export async function assertAllocationPermission(input: {
  actor: CurrentUser;
  action: CareAllocationCommandType;
  shift: Pick<
    CareShift,
    "id" | "participantId" | "organisationId" | "workerProfileId"
  >;
  offerWorkerUserId?: string | null;
}): Promise<void> {
  // shift.id is required so reservation-based multi-worker access can be checked.
  const { actor, action, shift } = input;

  if (isAdminRole(actor.primaryRole)) return;

  try {
    switch (action) {
      case "propose_allocation":
      case "confirm_allocation":
      case "amend_shift":
      case "cancel_assignment":
      case "cancel_occurrence":
      case "approve_swap": {
        if (actor.primaryRole !== "provider_admin") {
          throw new CareAllocationError(
            "Provider scheduler authority required",
            "FORBIDDEN",
          );
        }
        await assertProviderOrgAccess(actor, shift.organisationId);
        return;
      }
      case "accept_offer":
      case "decline_offer": {
        if (
          input.offerWorkerUserId &&
          input.offerWorkerUserId === actor.id
        ) {
          return;
        }
        if (actor.primaryRole === "support_worker") {
          // Ownership of the specific offer is validated in the command handler.
          return;
        }
        throw new CareAllocationError(
          "Worker may only respond to their own offers",
          "FORBIDDEN",
        );
      }
      case "request_swap": {
        if (actor.primaryRole === "support_worker") {
          await assertWorkerAssignedToShift(actor, shift);
          return;
        }
        if (actor.primaryRole === "provider_admin") {
          await assertProviderOrgAccess(actor, shift.organisationId);
          return;
        }
        throw new CareAllocationError("Swap request denied", "FORBIDDEN");
      }
      case "record_attendance": {
        if (actor.primaryRole === "support_worker") {
          await assertWorkerAssignedToShift(actor, shift);
          return;
        }
        if (actor.primaryRole === "provider_admin") {
          await assertProviderOrgAccess(actor, shift.organisationId);
          return;
        }
        throw new CareAllocationError("Attendance recording denied", "FORBIDDEN");
      }
      case "record_worker_notes": {
        if (actor.primaryRole === "support_worker") {
          await assertWorkerAssignedToShift(actor, shift);
          return;
        }
        throw new CareAllocationError(
          "Worker notes may only be recorded by the assigned worker",
          "FORBIDDEN",
        );
      }
      default: {
        const _exhaustive: never = action;
        throw new CareAllocationError(
          `Unsupported allocation action: ${_exhaustive}`,
          "UNSUPPORTED",
        );
      }
    }
  } catch (error) {
    toAllocationError(error);
  }
}

/**
 * Participant decisions are separate from provider/worker lifecycle mutations.
 */
export async function assertParticipantDecisionPermission(input: {
  actor: CurrentUser;
  participantId: string;
}): Promise<void> {
  if (isAdminRole(input.actor.primaryRole)) return;
  if (input.actor.id === input.participantId) return;

  // Explicit current delegate grant (scoped consent) — if none, forbid.
  const delegate = await prisma.consentRecord.findFirst({
    where: {
      subjectUserId: input.participantId,
      grantedToUserId: input.actor.id,
      status: "active",
      OR: [{ expiryDate: null }, { expiryDate: { gt: new Date() } }],
      purpose: { contains: "care_decision" },
    },
    select: { id: true },
  });
  if (!delegate) {
    throw new CareAllocationError(
      "Participant decision authority required",
      "FORBIDDEN",
    );
  }
}
