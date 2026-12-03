import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api/phase3-scope", () => ({
  assertOrganisationAccess: vi.fn(),
}));
vi.mock("@/lib/audit/audit-event-service", () => ({
  createAuditEvent: vi.fn(),
}));
vi.mock("@/lib/care/worker-eligibility", () => ({
  assertWorkerEvidenceEligible: vi.fn(),
}));
vi.mock("@/lib/config/provider-workforce", () => ({
  providerWorkforceConfig: {
    providerCloudEnabled: true,
    workerCloudEnabled: true,
    workerMatchingEnabled: true,
    continuityRecoveryEnabled: true,
    shiftNoteAssistantEnabled: false,
    automaticAssignmentEnabled: false,
  },
}));
vi.mock("@/lib/care/allocation", async () => {
  const actual = await vi.importActual<typeof import("@/lib/care/allocation")>(
    "@/lib/care/allocation",
  );
  return {
    ...actual,
    executeCareAllocationCommand: vi.fn(),
    executeParticipantOfferConfirm: vi.fn(),
  };
});
vi.mock("@/lib/prisma", () => {
  const shiftOffer = {
    upsert: vi.fn(),
    updateMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
  };
  const careShift = {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
  };
  const workerProfile = {
    findUnique: vi.fn(),
    findMany: vi.fn(),
  };
  const careShiftReservation = {
    findFirst: vi.fn(),
  };
  const workerUnavailabilityBlock = {
    findFirst: vi.fn(),
  };
  return {
    prisma: {
      availabilityWindow: { findFirst: vi.fn() },
      careShift,
      shiftOffer,
      workerProfile,
      careShiftReservation,
      workerUnavailabilityBlock,
      $transaction: vi.fn(async (callback) =>
        callback({ shiftOffer, careShift }),
      ),
    },
  };
});

import {
  executeCareAllocationCommand,
  executeParticipantOfferConfirm,
} from "@/lib/care/allocation";
import {
  createShiftOffer,
  participantConfirmShiftOffer,
  workerAcceptShiftOffer,
} from "@/lib/care/shift-offer-service";
import { prisma } from "@/lib/prisma";

const actor = {
  id: "provider-1",
  email: "provider@example.com",
  name: "Provider",
  phone: null,
  timezone: "Australia/Sydney",
  locale: "en-AU",
  primaryRole: "provider_admin" as const,
  roles: ["provider_admin" as const],
};
const shift = {
  id: "shift-1",
  careRequestId: "request-1",
  participantId: "participant-1",
  organisationId: "org-1",
  missionId: "mission-1",
  startAt: new Date("2026-07-20T09:00:00.000Z"),
  endAt: new Date("2026-07-20T11:00:00.000Z"),
  location: "Home",
  tasks: [],
  accessRequirementsSnapshot: {},
  revision: 1,
  requiredStaffingSlots: 1,
  status: "scheduled",
};

describe("provider workforce operations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.careShift.findUnique).mockResolvedValue(shift as never);
    vi.mocked(prisma.availabilityWindow.findFirst).mockResolvedValue({
      id: "window-1",
    } as never);
    vi.mocked(prisma.careShift.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.workerProfile.findUnique).mockResolvedValue({
      id: "worker-1",
      userId: "user-worker-1",
    } as never);
    vi.mocked(prisma.workerProfile.findMany).mockResolvedValue([
      { id: "worker-1" },
    ] as never);
    vi.mocked(prisma.careShiftReservation.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.workerUnavailabilityBlock.findFirst).mockResolvedValue(
      null,
    );
  });

  it("creates an idempotent participant-controlled shift offer", async () => {
    vi.mocked(prisma.shiftOffer.upsert).mockResolvedValue({
      id: "offer-1",
      status: "awaiting_participant",
    } as never);
    const offer = await createShiftOffer({
      actor,
      careShiftId: shift.id,
      workerProfileId: "worker-1",
      idempotencyKey: "ad4c6c1c-62b3-4a9f-ac92-04c630d39e31",
      requiredCredentialTypes: ["wwcc"],
      expiresAt: new Date("2026-07-19T00:00:00.000Z"),
    });
    expect(offer.status).toBe("awaiting_participant");
    expect(prisma.shiftOffer.upsert).toHaveBeenCalledTimes(1);
    const upsertArg = vi.mocked(prisma.shiftOffer.upsert).mock.calls[0]![0];
    expect(upsertArg.create.payloadHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("requires participant ownership to confirm an offer", async () => {
    vi.mocked(executeParticipantOfferConfirm).mockRejectedValue(
      new Error("SHIFT_OFFER_CONFIRMATION_INVALID"),
    );
    await expect(
      participantConfirmShiftOffer({
        offerId: "offer-1",
        participantId: "someone-else",
      }),
    ).rejects.toThrow("SHIFT_OFFER_CONFIRMATION_INVALID");
  });

  it("routes worker acceptance through allocation commands", async () => {
    vi.mocked(executeCareAllocationCommand).mockResolvedValue({
      ok: true,
      action: "accept_offer",
      careShiftId: shift.id,
      offerId: "offer-1",
      shift: shift as never,
      reservationId: "res-1",
    });
    const result = await workerAcceptShiftOffer({
      offerId: "offer-1",
      workerUserId: "user-worker-1",
      idempotencyKey: "idem-worker-accept-1",
    });
    expect(result.offerId).toBe("offer-1");
    expect(executeCareAllocationCommand).toHaveBeenCalledWith(
      expect.objectContaining({ id: "user-worker-1" }),
      expect.objectContaining({
        type: "accept_offer",
        offerId: "offer-1",
        idempotencyKey: "idem-worker-accept-1",
      }),
    );
  });
});
