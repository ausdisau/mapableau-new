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
import { commitCareMatchLive } from "@/lib/care/matching/live-commitment";
import { careMatchApiRequestSchema, runCareMatch } from "@/lib/care/matching/service";
import {
  buildSharingCard,
  defaultSharedFields,
  shareableFieldSchema,
  type ShareableField,
} from "@/lib/care/matching/sharing";
import { getCareMatchingConfig } from "@/lib/config/care-matching";
import { prisma } from "@/lib/prisma";

// Practice mode only. Live commitments are stored as shift offers.
const practiceStore = createMemoryCommitmentStore();

const commitSchema = z.object({
  idempotencyKey: z.string().trim().regex(/^[A-Za-z0-9-]{8,80}$/),
  request: careMatchApiRequestSchema,
  workerProfileId: z.string().trim().min(1).max(64),
  occurrenceIds: z.array(z.string().trim().max(16)).min(1).max(26),
  sharedFields: z.array(shareableFieldSchema).max(10).optional(),
  /** The person has seen the terms and the sharing card. */
  confirmed: z.literal(true),
});

async function briefValues(params: {
  participantId: string;
  fields: ShareableField[];
  goal: string;
  requirements: Array<{ kind: string; value: string }>;
}): Promise<Partial<Record<ShareableField, string>>> {
  const values: Partial<Record<ShareableField, string>> = {};
  const join = (kind: string) =>
    params.requirements.filter((item) => item.kind === kind).map((item) => item.value).join("; ");
  if (params.fields.includes("preferred_name")) {
    const profile = await prisma.participantProfile.findUnique({
      where: { userId: params.participantId },
      select: { preferredName: true, displayName: true },
    });
    const name = profile?.preferredName ?? profile?.displayName;
    if (name) values.preferred_name = name;
  }
  if (params.fields.includes("communication_summary")) {
    const communication = join("communication_method");
    if (communication) values.communication_summary = `Communicates using ${communication}`;
  }
  if (params.fields.includes("what_matters_today")) values.what_matters_today = params.goal;
  if (params.fields.includes("access_requirements")) {
    const access = join("access_skill");
    if (access) values.access_requirements = access;
  }
  return values;
}

/**
 * POST /api/care/matching/commit
 * The server re-runs the plan and refuses any worker who does not meet every
 * essential for every chosen time. Idempotent on the key.
 * Practice mode keeps a simulated commitment in memory. With live commitments
 * on, it records brief consent and creates participant-confirmed shift offers;
 * the worker is assigned only when they accept.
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
    const fits = chosen.map((plan) =>
      plan.options.find((option) => option.workerProfileId === input.workerProfileId),
    );
    if (chosen.length !== input.occurrenceIds.length || fits.some((fit) => !fit)) {
      return NextResponse.json(
        {
          error: "This worker no longer meets every essential for the times chosen. Nothing was sent.",
          humanSupport: run.result.humanSupport,
        },
        { status: 409 },
      );
    }
    const worker = fits[0]!;
    const times = chosen.map((plan, index) => ({
      occurrenceId: plan.occurrence.id,
      startAt: fits[index]!.proposedStartAt,
      endAt: fits[index]!.proposedEndAt,
    }));
    const sharedFields = input.sharedFields ?? defaultSharedFields();
    const sharingCard = buildSharingCard({
      recipient: {
        workerProfileId: worker.workerProfileId,
        displayName: worker.displayName,
        organisationName: worker.organisationName,
      },
      fields: sharedFields,
      supportSummary: input.request.goal.slice(0, 140),
      shiftEndAt: times.at(-1)!.endAt,
    });

    if (run.dataSource === "live" && config.liveCommitments) {
      const live = await commitCareMatchLive({
        participantId: user.id,
        idempotencyKey: input.idempotencyKey,
        worker: {
          workerProfileId: worker.workerProfileId,
          organisationId: worker.organisationId,
          displayName: worker.displayName,
        },
        times,
        supportTypes: input.request.requirements
          .filter((item) => item.kind === "support_type")
          .map((item) => item.value),
        backupRule: input.request.backupPreference,
        sharedFields,
        briefValues: await briefValues({
          participantId: user.id,
          fields: sharedFields,
          goal: input.request.goal,
          requirements: input.request.requirements,
        }),
      });
      return NextResponse.json({ mode: "live", ...live, sharingCard });
    }

    const { commitment, replayed } = prepareSimulatedCommitment({
      idempotencyKey: input.idempotencyKey,
      store: practiceStore,
      terms: {
        participantId: user.id,
        workerProfileId: worker.workerProfileId,
        organisationId: worker.organisationId,
        occurrences: times.map(({ startAt, endAt }) => ({ startAt, endAt })),
        backupRule: input.request.backupPreference,
        sharedFields,
      },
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

    return NextResponse.json({ mode: "practice", commitment, replayed, sharingCard });
  } catch (error) {
    if (error instanceof IdempotencyKeyReusedError) {
      return NextResponse.json(
        { error: "This confirmation was already used for different details. Please start again." },
        { status: 409 },
      );
    }
    if (error instanceof Error && error.message === "COMMITMENT_WITHDRAWN") {
      return NextResponse.json({ error: "You withdrew this request. Choose again to send a new one." }, { status: 409 });
    }
    if (error instanceof Error && error.message === "TIME_IN_PAST") {
      return NextResponse.json({ error: "That time has already passed. Nothing was sent." }, { status: 409 });
    }
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Please check the details of your request.", issues: error.flatten() },
        { status: 400 },
      );
    }
    console.error("[care-matching-commit]", error);
    return NextResponse.json({ error: "Nothing was sent. Please try again." }, { status: 500 });
  }
}
