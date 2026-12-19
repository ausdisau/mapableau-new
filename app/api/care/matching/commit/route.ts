import { NextResponse } from "next/server";
import { z, ZodError } from "zod";

import { requireApiSession } from "@/lib/api/auth-handler";
import { createAuditEvent } from "@/lib/audit/audit-event-service";
import { hasPermission } from "@/lib/auth/permissions";
import {
  createMemoryCommitmentStore,
  IdempotencyKeyReusedError,
  prepareSimulatedCommitment,
} from "@/lib/care/matching/commitment";
import { careMatchApiRequestSchema, runCareMatch } from "@/lib/care/matching/service";
import { buildSharingCard, defaultSharedFields, shareableFieldSchema } from "@/lib/care/matching/sharing";
import { getCareMatchingConfig } from "@/lib/config/care-matching";

// Process-local store: the commitment is simulated (no booking is written), so a
// durable store is not needed until live commitments exist.
const store = createMemoryCommitmentStore();

const commitSchema = z.object({
  idempotencyKey: z.string().trim().regex(/^[A-Za-z0-9-]{8,80}$/),
  request: careMatchApiRequestSchema,
  workerProfileId: z.string().trim().min(1).max(64),
  occurrenceIds: z.array(z.string().trim().max(16)).min(1).max(26),
  sharedFields: z.array(shareableFieldSchema).max(10).optional(),
  /** The person has seen the terms and the sharing card. */
  confirmed: z.literal(true),
});

/**
 * POST /api/care/matching/commit
 * Simulated commitment. The server re-runs the plan and refuses any worker who
 * does not meet every essential for every chosen time. Idempotent on the key.
 */
export async function POST(request: Request) {
  const user = await requireApiSession();
  if (user instanceof Response) return user;

  const config = getCareMatchingConfig();
  if (!config.enabled) {
    return NextResponse.json({ error: "Care matching is not switched on." }, { status: 503 });
  }
  if (!hasPermission(user.primaryRole, "care:read:self")) {
    return NextResponse.json({ error: "You cannot use care matching for this account." }, { status: 403 });
  }

  try {
    const input = commitSchema.parse(await request.json());
    const run = await runCareMatch({ userId: user.id, request: input.request });
    if (run.result.kind !== "plan") {
      return NextResponse.json(
        { error: "Planning has stopped so a person can help.", humanSupport: run.result.humanSupport },
        { status: 409 },
      );
    }

    const chosen = run.result.occurrences.filter((plan) =>
      input.occurrenceIds.includes(plan.occurrence.id),
    );
    const fitsEvery =
      chosen.length === input.occurrenceIds.length &&
      chosen.every((plan) =>
        plan.options.some((option) => option.workerProfileId === input.workerProfileId),
      );
    const occurrenceOption = chosen[0]?.options.find(
      (item) => item.workerProfileId === input.workerProfileId,
    );
    if (!fitsEvery || !occurrenceOption) {
      return NextResponse.json(
        {
          error:
            "This worker no longer meets every essential for the times chosen. Nothing was committed.",
          humanSupport: run.result.humanSupport,
        },
        { status: 409 },
      );
    }

    const times = chosen.map((plan) => {
      const fit = plan.options.find((item) => item.workerProfileId === input.workerProfileId)!;
      return { startAt: fit.proposedStartAt, endAt: fit.proposedEndAt };
    });
    const sharedFields = input.sharedFields ?? defaultSharedFields();
    const organisationId = occurrenceOption.organisationId;

    const { commitment, replayed } = prepareSimulatedCommitment({
      idempotencyKey: input.idempotencyKey,
      store,
      terms: {
        participantId: user.id,
        workerProfileId: input.workerProfileId,
        organisationId,
        occurrences: times,
        backupRule: input.request.backupPreference,
        sharedFields,
      },
    });

    const sharingCard = buildSharingCard({
      recipient: {
        workerProfileId: input.workerProfileId,
        displayName: occurrenceOption.displayName,
        organisationName: occurrenceOption.organisationName,
      },
      fields: sharedFields,
      supportSummary: input.request.goal.slice(0, 140),
      shiftEndAt: times.at(-1)!.endAt,
    });

    if (config.auditEnabled && !replayed) {
      await createAuditEvent({
        actorUserId: user.id,
        actorRole: user.primaryRole,
        participantId: user.id,
        action: "care.matching.commitment_simulated",
        entityType: "CareMatchCommitment",
        entityId: commitment.id,
        metadata: {
          dataSource: run.dataSource,
          occurrenceCount: times.length,
          sharedFieldCount: sharedFields.length,
          backupRule: input.request.backupPreference,
        },
      });
    }

    return NextResponse.json({ commitment, replayed, sharingCard });
  } catch (error) {
    if (error instanceof IdempotencyKeyReusedError) {
      return NextResponse.json(
        { error: "This confirmation was already used for different details. Please start again." },
        { status: 409 },
      );
    }
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Please check the details of your request.", issues: error.flatten() },
        { status: 400 },
      );
    }
    console.error("[care-matching-commit]", error);
    return NextResponse.json({ error: "Nothing was committed. Please try again." }, { status: 500 });
  }
}
