import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api/organisation-scope", () => ({
  getUserOrganisationIds: vi.fn(async () => ["org-1"]),
}));
vi.mock("@/lib/audit/audit-event-service", () => ({
  createAuditEvent: vi.fn(),
}));
vi.mock("@/lib/platform/event-outbox-service", () => ({
  appendCloudEvent: vi.fn(),
}));
vi.mock("@/lib/prisma", () => {
  const careShift = {
    findUnique: vi.fn(),
    findUniqueOrThrow: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  };
  const careStaffingSlot = {
    upsert: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    count: vi.fn(),
  };
  const careShiftReservation = {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    count: vi.fn(),
  };
  const careSchedulingCommandReceipt = {
    findUnique: vi.fn(),
    create: vi.fn(),
  };
  const careSchedulingException = {
    create: vi.fn(),
  };
  const careShiftCancellation = {
    create: vi.fn(),
  };
  const shiftOffer = {
    findUnique: vi.fn(),
    updateMany: vi.fn(),
  };
  const workerProfile = {
    findUnique: vi.fn(),
  };
  const availabilityWindow = {
    count: vi.fn(),
    findFirst: vi.fn(),
  };
  const workerCredentialEvidence = {
    findMany: vi.fn(),
  };
  const workerUnavailabilityBlock = {
    findFirst: vi.fn(),
  };
  const careBookingWorker = {
    upsert: vi.fn(),
  };
  const careRosterAssignment = {
    create: vi.fn(),
  };
  const enterpriseProviderWorkspace = {
    findFirst: vi.fn(),
  };
  const tenant = {
    findUnique: vi.fn(),
    create: vi.fn(),
  };
  const tx = {
    careShift,
    careStaffingSlot,
    careShiftReservation,
    careSchedulingCommandReceipt,
    careSchedulingException,
    careShiftCancellation,
    shiftOffer,
    workerProfile,
    workerUnavailabilityBlock,
    careBookingWorker,
    careRosterAssignment,
    enterpriseProviderWorkspace,
    tenant,
    availabilityWindow,
    workerCredentialEvidence,
    $queryRawUnsafe: vi.fn(),
    auditEvent: { create: vi.fn() },
  };
  return {
    prisma: {
      ...tx,
      $transaction: vi.fn(async (cb) => cb(tx)),
      consentRecord: { findFirst: vi.fn() },
    },
  };
});

import {
  CareAllocationError,
  executeCareAllocationCommand,
} from "@/lib/care/allocation";
import { isCareAllocationMutationEnabled } from "@/lib/care/allocation/gates";
import { prisma } from "@/lib/prisma";

const provider = {
  id: "provider-1",
  email: "provider@example.com",
  name: "Provider",
  phone: null,
  timezone: "Australia/Sydney",
  locale: "en-AU",
  primaryRole: "provider_admin" as const,
  roles: ["provider_admin" as const],
};

const worker = {
  id: "worker-user-1",
  email: "worker@example.com",
  name: "Worker",
  phone: null,
  timezone: "Australia/Sydney",
  locale: "en-AU",
  primaryRole: "support_worker" as const,
  roles: ["support_worker" as const],
};

const baseShift = {
  id: "shift-1",
  careRequestId: "req-1",
  careBookingId: "booking-1",
  participantId: "participant-1",
  organisationId: "org-1",
  workerProfileId: "wp-1",
  startAt: new Date("2026-07-20T09:00:00.000Z"),
  endAt: new Date("2026-07-20T11:00:00.000Z"),
  location: "Home",
  tasks: [],
  accessRequirementsSnapshot: {},
  status: "worker_assigned",
  revision: 1,
  requiredStaffingSlots: 1,
  missionId: null,
  workerAcceptanceStatus: "pending",
  participantApprovalStatus: "pending",
  staffingSlots: [{ id: "slot-1", slotIndex: 0, required: true, status: "filled" }],
  reservations: [
    {
      id: "res-1",
      staffingSlotId: "slot-1",
      workerProfileId: "wp-1",
      status: "confirmed",
      staffingSlot: { id: "slot-1", slotIndex: 0 },
    },
  ],
};

describe("care allocation lifecycle transitions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    expect(isCareAllocationMutationEnabled()).toBe(true);
    vi.mocked(prisma.careShift.findUnique).mockResolvedValue(baseShift as never);
    vi.mocked(prisma.careShift.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.careShift.findUniqueOrThrow).mockResolvedValue({
      ...baseShift,
      revision: 2,
    } as never);
    vi.mocked(prisma.careSchedulingCommandReceipt.findUnique).mockResolvedValue(
      null as never,
    );
    vi.mocked(prisma.careSchedulingCommandReceipt.create).mockResolvedValue(
      {} as never,
    );
    vi.mocked(prisma.careSchedulingException.create).mockResolvedValue({
      id: "exc-1",
    } as never);
    vi.mocked(prisma.workerProfile.findUnique).mockResolvedValue({
      id: "wp-1",
      userId: "worker-user-1",
      organisationId: "org-1",
      active: true,
      displayName: "Worker",
      verificationStatus: "verified",
      workerScreeningStatus: "verified",
      highIntensityCompetencyVerified: true,
    } as never);
    vi.mocked(prisma.availabilityWindow.count).mockResolvedValue(0);
    vi.mocked(prisma.workerCredentialEvidence.findMany).mockResolvedValue([]);
    vi.mocked(prisma.workerUnavailabilityBlock.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.enterpriseProviderWorkspace.findFirst).mockResolvedValue(
      null,
    );
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      id: "tenant-1",
    } as never);
    vi.mocked(prisma.careStaffingSlot.findMany).mockResolvedValue([
      { id: "slot-1", required: true, status: "filled" },
    ] as never);
    vi.mocked(prisma.careStaffingSlot.count).mockResolvedValue(0);
  });

  it("provider confirm_allocation leaves workerAcceptanceStatus pending", async () => {
    vi.mocked(prisma.careStaffingSlot.upsert).mockResolvedValue({
      id: "slot-1",
      careShiftId: "shift-1",
      slotIndex: 0,
      status: "required",
    } as never);
    vi.mocked(prisma.careShiftReservation.findMany).mockResolvedValue([]);
    vi.mocked(prisma.careShiftReservation.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.careShiftReservation.create).mockResolvedValue({
      id: "res-new",
    } as never);
    vi.mocked(prisma.careShiftReservation.count).mockResolvedValue(1);
    vi.mocked(prisma.careStaffingSlot.findMany).mockResolvedValue([
      { status: "filled", required: true },
    ] as never);
    vi.mocked(prisma.careShift.findUnique).mockResolvedValue({
      ...baseShift,
      status: "scheduled",
      workerProfileId: null,
      reservations: [],
      staffingSlots: [],
    } as never);
    vi.mocked(prisma.careShift.findUniqueOrThrow).mockResolvedValue({
      ...baseShift,
      status: "worker_assigned",
      workerAcceptanceStatus: "pending",
      revision: 2,
    } as never);

    const result = await executeCareAllocationCommand(provider, {
      type: "confirm_allocation",
      careShiftId: "shift-1",
      workerProfileId: "wp-1",
      idempotencyKey: "idem-confirm-pending-1",
    });

    expect(result.ok).toBe(true);
    expect(prisma.careShift.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          workerAcceptanceStatus: "pending",
        }),
      }),
    );
  });

  it("cancel_assignment releases reservation without cancelling occurrence", async () => {
    vi.mocked(prisma.careShiftReservation.findFirst).mockResolvedValue({
      id: "res-1",
      staffingSlotId: "slot-1",
      workerProfileId: "wp-1",
      staffingSlot: { id: "slot-1", slotIndex: 0 },
    } as never);
    vi.mocked(prisma.careShiftReservation.findMany).mockResolvedValue([]);
    vi.mocked(prisma.careShiftReservation.update).mockResolvedValue({} as never);
    vi.mocked(prisma.careStaffingSlot.update).mockResolvedValue({} as never);
    vi.mocked(prisma.careShift.findUniqueOrThrow).mockResolvedValue({
      ...baseShift,
      status: "scheduled",
      workerProfileId: null,
      revision: 2,
    } as never);

    const result = await executeCareAllocationCommand(provider, {
      type: "cancel_assignment",
      careShiftId: "shift-1",
      reason: "Worker unavailable",
      idempotencyKey: "idem-cancel-assign-1",
    });

    expect(result.ok).toBe(true);
    expect(result.exceptionId).toBe("exc-1");
    expect(prisma.careShift.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "scheduled",
          workerProfileId: null,
        }),
      }),
    );
    expect(prisma.careShiftCancellation.create).not.toHaveBeenCalled();
  });

  it("attendance after cancellation opens review exception without mutating shift", async () => {
    vi.mocked(prisma.careShift.findUnique).mockResolvedValue({
      ...baseShift,
      status: "cancelled",
    } as never);

    const result = await executeCareAllocationCommand(worker, {
      type: "record_attendance",
      careShiftId: "shift-1",
      attendanceAction: "check_in",
      deviceRecordedAt: new Date("2026-07-20T09:05:00.000Z"),
      idempotencyKey: "idem-offline-after-cancel-1",
    });

    expect(result.ok).toBe(true);
    expect(result.exceptionId).toBe("exc-1");
    expect(result.message).toMatch(/review/i);
    expect(prisma.careShift.updateMany).not.toHaveBeenCalled();
  });

  it("rejects attendance without confirmed reservation", async () => {
    vi.mocked(prisma.careShiftReservation.findFirst).mockResolvedValue(null);

    await expect(
      executeCareAllocationCommand(worker, {
        type: "record_attendance",
        careShiftId: "shift-1",
        attendanceAction: "check_in",
        idempotencyKey: "idem-attendance-no-res-1",
      }),
    ).rejects.toBeInstanceOf(CareAllocationError);
  });

  it("replays receipt before treating expected revision as stale", async () => {
    const { hashCommandInput } = await import(
      "@/lib/care/allocation/material-terms"
    );
    const { careAllocationCommandSchema } = await import(
      "@/lib/care/allocation/commands"
    );
    const command = careAllocationCommandSchema.parse({
      type: "cancel_assignment",
      careShiftId: "shift-1",
      reason: "Worker unavailable",
      expectedShiftRevision: 1,
      idempotencyKey: "idem-replay-after-revision-1",
    });
    vi.mocked(prisma.careShift.findUnique).mockResolvedValue({
      ...baseShift,
      revision: 2,
    } as never);
    vi.mocked(prisma.careSchedulingCommandReceipt.findUnique).mockResolvedValue(
      {
        inputHash: hashCommandInput(command),
        resultJson: {
          ok: true,
          action: "cancel_assignment",
          careShiftId: "shift-1",
          exceptionId: "exc-old",
        },
      } as never,
    );

    const result = await executeCareAllocationCommand(provider, command);
    expect(result.replayed).toBe(true);
    expect(result.exceptionId).toBe("exc-old");
  });
});
