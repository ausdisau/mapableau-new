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
    update: vi.fn(),
    updateMany: vi.fn(),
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

const shift = {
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
  workerAcceptanceStatus: "accepted",
  staffingSlots: [],
  reservations: [],
};

describe("care allocation commands and permissions", () => {
  beforeEach(() => {
    vi.stubEnv("CARE_ALLOCATION_MUTATIONS_ENABLED", "true");
    vi.clearAllMocks();
    vi.mocked(prisma.careShift.findUnique).mockResolvedValue(shift as never);
    vi.mocked(prisma.careSchedulingCommandReceipt.findUnique).mockResolvedValue(
      null as never,
    );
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
    vi.mocked(prisma.careShift.updateMany).mockResolvedValue({ count: 1 });
    vi.mocked(prisma.careShift.findUniqueOrThrow).mockImplementation(
      (async (args: { where: { id?: string } }) =>
        ({ ...shift, id: args.where.id ?? shift.id }) as never) as never,
    );
    vi.mocked(prisma.careShiftReservation.findMany).mockResolvedValue([]);
    vi.mocked(prisma.careShiftReservation.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.workerUnavailabilityBlock.findFirst).mockResolvedValue(
      null,
    );
    vi.mocked(prisma.careStaffingSlot.upsert).mockResolvedValue({
      id: "slot-1",
      careShiftId: "shift-1",
      slotIndex: 0,
      status: "required",
    } as never);
    vi.mocked(prisma.enterpriseProviderWorkspace.findFirst).mockResolvedValue(
      null,
    );
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      id: "tenant-1",
    } as never);
  });

  it("rejects worker notes actor attempting reassignment via confirm_allocation", async () => {
    await expect(
      executeCareAllocationCommand(worker, {
        type: "confirm_allocation",
        careShiftId: "shift-1",
        workerProfileId: "wp-2",
        idempotencyKey: "idem-reassign-1",
      }),
    ).rejects.toMatchObject({
      name: "CareAllocationError",
      code: "FORBIDDEN",
    });
  });

  it("allows assigned worker to record notes only", async () => {
    vi.mocked(prisma.careShift.update).mockResolvedValue({
      ...shift,
      workerNotes: "Arrived safely",
    } as never);
    vi.mocked(prisma.careSchedulingCommandReceipt.create).mockResolvedValue(
      {} as never,
    );

    const result = await executeCareAllocationCommand(worker, {
      type: "record_worker_notes",
      careShiftId: "shift-1",
      workerNotes: "Arrived safely",
      idempotencyKey: "idem-notes-1",
    });
    expect(result.ok).toBe(true);
    expect(result.action).toBe("record_worker_notes");
    expect(prisma.careShift.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { workerNotes: "Arrived safely" },
      }),
    );
  });

  it("replays identical idempotent confirm without creating another reservation", async () => {
    const { hashCommandInput } = await import(
      "@/lib/care/allocation/material-terms"
    );
    const { careAllocationCommandSchema } = await import(
      "@/lib/care/allocation/commands"
    );
    const command = careAllocationCommandSchema.parse({
      type: "confirm_allocation",
      careShiftId: "shift-1",
      workerProfileId: "wp-1",
      idempotencyKey: "idem-confirm-1",
    });
    vi.mocked(prisma.careSchedulingCommandReceipt.findUnique).mockResolvedValue(
      {
        inputHash: hashCommandInput(command),
        resultJson: {
          ok: true,
          action: "confirm_allocation",
          careShiftId: "shift-1",
          reservationId: "res-1",
        },
      } as never,
    );

    const result = await executeCareAllocationCommand(provider, command);
    expect(result.replayed).toBe(true);
    expect(prisma.careShiftReservation.create).not.toHaveBeenCalled();
  });

  it("rejects different input with the same idempotency key", async () => {
    const { hashCommandInput } = await import(
      "@/lib/care/allocation/material-terms"
    );
    vi.mocked(prisma.careSchedulingCommandReceipt.findUnique).mockResolvedValue(
      {
        inputHash: hashCommandInput({ different: true }),
        resultJson: { ok: true, action: "confirm_allocation", careShiftId: "shift-1" },
      } as never,
    );

    await expect(
      executeCareAllocationCommand(provider, {
        type: "confirm_allocation",
        careShiftId: "shift-1",
        workerProfileId: "wp-1",
        idempotencyKey: "idem-same-key",
      }),
    ).rejects.toBeInstanceOf(CareAllocationError);
  });
});
