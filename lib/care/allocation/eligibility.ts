import type { Prisma } from "@prisma/client";

import { CareAllocationError } from "@/lib/care/allocation/errors";
import { assertNoUnavailabilityConflict } from "@/lib/care/allocation/reservations";
import { evaluateWorkforceEvidence } from "@mapable/domain-workforce";

type WorkerEligibilityRow = {
  id: string;
  organisationId: string;
  active: boolean;
  verificationStatus: string;
  workerScreeningStatus: string;
  highIntensityCompetencyVerified: boolean;
};

function bookingHasHighIntensityTasks(tasks: unknown): boolean {
  if (!Array.isArray(tasks)) return false;
  return tasks.some(
    (task) =>
      task &&
      typeof task === "object" &&
      "intensity" in task &&
      (task as { intensity?: string }).intensity === "high",
  );
}

/**
 * In-transaction eligibility for confirmation / acceptance.
 * Credentials and screening are revalidated against current evidence.
 */
export async function assertWorkerEligibleForAllocation(input: {
  tx: Prisma.TransactionClient;
  worker: WorkerEligibilityRow;
  organisationId: string;
  tasks: unknown;
  startsAt: Date;
  endsAt: Date;
  requiredCredentialTypes: string[];
}): Promise<void> {
  if (!input.worker.active) {
    throw new CareAllocationError("Worker is inactive", "BUSINESS_CONFLICT", {
      reasonCode: "WORKER_INACTIVE",
    });
  }
  if (input.worker.organisationId !== input.organisationId) {
    throw new CareAllocationError(
      "Worker is outside provider organisational scope",
      "FORBIDDEN",
      { reasonCode: "WORKER_ORG_MISMATCH" },
    );
  }
  if (input.worker.verificationStatus !== "verified") {
    throw new CareAllocationError(
      "Worker is not verified",
      "BUSINESS_CONFLICT",
      { reasonCode: "WORKER_NOT_VERIFIED" },
    );
  }
  if (input.worker.workerScreeningStatus !== "verified") {
    throw new CareAllocationError(
      "Worker screening is required",
      "BUSINESS_CONFLICT",
      { reasonCode: "WORKER_SCREENING_REQUIRED" },
    );
  }
  if (
    bookingHasHighIntensityTasks(input.tasks) &&
    !input.worker.highIntensityCompetencyVerified
  ) {
    throw new CareAllocationError(
      "High-intensity competency required",
      "BUSINESS_CONFLICT",
      { reasonCode: "HIGH_INTENSITY_COMPETENCY_REQUIRED" },
    );
  }

  await assertNoUnavailabilityConflict({
    tx: input.tx,
    workerProfileId: input.worker.id,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
  });

  if (input.requiredCredentialTypes.length > 0) {
    const evidence = await input.tx.workerCredentialEvidence.findMany({
      where: { workerProfileId: input.worker.id },
    });
    const result = evaluateWorkforceEvidence({
      evidence: evidence.map((record) => ({
        credentialType: record.credentialType,
        verificationStatus:
          record.verificationStatus === "verified" ||
          record.verificationStatus === "pending_review" ||
          record.verificationStatus === "expired" ||
          record.verificationStatus === "revoked"
            ? record.verificationStatus
            : "unverified",
        expiresAt: record.expiresAt?.toISOString() ?? null,
        revokedAt: record.revokedAt?.toISOString() ?? null,
      })),
      requiredCredentialTypes: input.requiredCredentialTypes,
    });
    if (!result.eligible) {
      throw new CareAllocationError(
        "Worker credential evidence does not meet required types",
        "BUSINESS_CONFLICT",
        {
          reasonCode:
            result.reasonCodes[0] ?? "WORKER_CREDENTIAL_EVIDENCE_REQUIRED",
        },
      );
    }
  }

  // Recurring weekly availability — soft-required when windows exist for the profile.
  const dayName = input.startsAt
    .toLocaleDateString("en-AU", {
      weekday: "long",
      timeZone: "Australia/Sydney",
    })
    .toUpperCase();
  const timeValue = (date: Date) =>
    date.toLocaleTimeString("en-AU", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Australia/Sydney",
    });
  const windowCount = await input.tx.availabilityWindow.count({
    where: { workerProfileId: input.worker.id, active: true },
  });
  if (windowCount > 0) {
    const window = await input.tx.availabilityWindow.findFirst({
      where: {
        workerProfileId: input.worker.id,
        active: true,
        dayOfWeek: dayName as
          | "MONDAY"
          | "TUESDAY"
          | "WEDNESDAY"
          | "THURSDAY"
          | "FRIDAY"
          | "SATURDAY"
          | "SUNDAY",
        startTime: { lte: timeValue(input.startsAt) },
        endTime: { gte: timeValue(input.endsAt) },
        effectiveFrom: { lte: input.startsAt },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: input.endsAt } }],
      },
      select: { id: true },
    });
    if (!window) {
      throw new CareAllocationError(
        "Worker recurring availability does not cover this occurrence",
        "BUSINESS_CONFLICT",
        { reasonCode: "WORKER_AVAILABILITY_MISSING" },
      );
    }
  }
}
