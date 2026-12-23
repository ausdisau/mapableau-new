import { Prisma, type EvolutionJobKind, type EvolutionJobStatus } from "@prisma/client";

import { evolutionConfig } from "@/lib/config/evolution";
import { prisma } from "@/lib/prisma";

import { isEvolutionPaused } from "./control-state";

const DEFAULT_LEASE_MS = 15 * 60 * 1000;

export type LeaseAcquireResult =
  | {
      ok: true;
      leaseId: string;
      attempt: number;
      resumed: boolean;
    }
  | {
      ok: false;
      reason:
        | "paused"
        | "duplicate"
        | "max_retries"
        | "held_by_other"
        | "disabled";
      leaseId?: string;
    };

export function buildIdempotencyKey(
  jobKind: EvolutionJobKind,
  windowIso: string,
  tenantKey = "default",
): string {
  return `${jobKind}:${tenantKey}:${windowIso}`;
}

/** Hour bucket for cron idempotency (UTC). */
export function hourWindowIso(date = new Date()): string {
  const d = new Date(date);
  d.setUTCMinutes(0, 0, 0);
  return d.toISOString();
}

/** Day bucket for weekly consolidation. */
export function weekWindowIso(date = new Date()): string {
  const d = new Date(date);
  const day = d.getUTCDay();
  const diff = (day + 6) % 7; // Monday-start
  d.setUTCDate(d.getUTCDate() - diff);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString().slice(0, 10);
}

export async function acquireEvolutionJobLease(input: {
  jobKind: EvolutionJobKind;
  idempotencyKey: string;
  owner: string;
  leaseMs?: number;
  maxAttempts?: number;
}): Promise<LeaseAcquireResult> {
  if (await isEvolutionPaused()) {
    return { ok: false, reason: "paused" };
  }

  const maxAttempts = input.maxAttempts ?? evolutionConfig.maxRetries + 1;
  const leaseMs = input.leaseMs ?? DEFAULT_LEASE_MS;
  const now = new Date();
  const expires = new Date(now.getTime() + leaseMs);

  const existing = await prisma.evolutionJobLease.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });

  if (existing) {
    if (
      existing.status === "succeeded" ||
      existing.status === "skipped"
    ) {
      return { ok: false, reason: "duplicate", leaseId: existing.id };
    }

    if (
      existing.status === "running" &&
      existing.leaseExpiresAt &&
      existing.leaseExpiresAt > now &&
      existing.leaseOwner !== input.owner
    ) {
      return { ok: false, reason: "held_by_other", leaseId: existing.id };
    }

    if (existing.attempt >= existing.maxAttempts) {
      return { ok: false, reason: "max_retries", leaseId: existing.id };
    }

    const updated = await prisma.evolutionJobLease.update({
      where: { id: existing.id },
      data: {
        status: "running",
        leaseOwner: input.owner,
        leaseExpiresAt: expires,
        attempt: existing.attempt + 1,
        startedAt: now,
        lastError: null,
      },
    });
    return {
      ok: true,
      leaseId: updated.id,
      attempt: updated.attempt,
      resumed: true,
    };
  }

  try {
    const created = await prisma.evolutionJobLease.create({
      data: {
        jobKind: input.jobKind,
        idempotencyKey: input.idempotencyKey,
        status: "running",
        leaseOwner: input.owner,
        leaseExpiresAt: expires,
        attempt: 1,
        maxAttempts,
        startedAt: now,
      },
    });
    return {
      ok: true,
      leaseId: created.id,
      attempt: 1,
      resumed: false,
    };
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      return { ok: false, reason: "duplicate" };
    }
    throw err;
  }
}

export async function completeEvolutionJobLease(input: {
  leaseId: string;
  status: Extract<
    EvolutionJobStatus,
    | "succeeded"
    | "failed"
    | "skipped"
    | "timed_out"
    | "budget_exhausted"
  >;
  resultJson?: Prisma.InputJsonValue;
  lastError?: string;
}) {
  return prisma.evolutionJobLease.update({
    where: { id: input.leaseId },
    data: {
      status: input.status,
      resultJson: input.resultJson,
      lastError: input.lastError,
      finishedAt: new Date(),
      leaseExpiresAt: new Date(),
    },
  });
}

export async function listMissedEvolutionRuns(input: {
  jobKind: EvolutionJobKind;
  since: Date;
}) {
  return prisma.evolutionJobLease.findMany({
    where: {
      jobKind: input.jobKind,
      createdAt: { gte: input.since },
      OR: [
        { status: "failed" },
        { status: "timed_out" },
        {
          status: "running",
          leaseExpiresAt: { lt: new Date() },
        },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}
