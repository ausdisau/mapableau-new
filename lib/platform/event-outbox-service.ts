import { randomUUID } from "crypto";

import type { Prisma } from "@prisma/client";
import { z } from "zod";

import type { QueueProvider } from "@/lib/platform/cloud-providers";
import { prisma } from "@/lib/prisma";

export const cloudEventEnvelopeSchema = z.object({
  id: z.string().uuid(),
  type: z.string().min(1),
  version: z.number().int().positive(),
  occurredAt: z.string().datetime(),
  tenantId: z.string().min(1),
  participantId: z.string().optional(),
  missionId: z.string().optional(),
  sourceModule: z.string().min(1),
  sourceEntityId: z.string().optional(),
  correlationId: z.string().uuid(),
  causationId: z.string().uuid().optional(),
  traceId: z.string().min(1),
  topic: z.string().min(1),
  payload: z.record(z.string(), z.unknown()),
});

export async function appendCloudEvent(
  tx: Prisma.TransactionClient,
  input: z.infer<typeof cloudEventEnvelopeSchema>,
) {
  const event = cloudEventEnvelopeSchema.parse(input);
  return tx.cloudEventOutbox.create({
    data: {
      id: event.id,
      eventType: event.type,
      schemaVersion: event.version,
      topic: event.topic,
      tenantId: event.tenantId,
      participantId: event.participantId,
      missionId: event.missionId,
      sourceModule: event.sourceModule,
      sourceEntityId: event.sourceEntityId,
      correlationId: event.correlationId,
      causationId: event.causationId,
      traceId: event.traceId,
      payloadJson: event.payload as Prisma.InputJsonValue,
      occurredAt: new Date(event.occurredAt),
    },
  });
}

const DEFAULT_LEASE_MS = 30_000;

/**
 * Atomically claim pending cloud events with an expiring lease.
 * Claim briefly, commit, perform external work, then complete/fail.
 */
export async function claimCloudEvents(input: {
  workerId: string;
  limit?: number;
  leaseMs?: number;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const leaseExpiresAt = new Date(
    now.getTime() + (input.leaseMs ?? DEFAULT_LEASE_MS),
  );
  const ownershipToken = randomUUID();
  const limit = input.limit ?? 50;

  return prisma.$transaction(async (tx) => {
    const due = await tx.cloudEventOutbox.findMany({
      where: {
        publishedAt: null,
        deadLetteredAt: null,
        OR: [
          { leaseExpiresAt: null },
          { leaseExpiresAt: { lte: now } },
        ],
        AND: [
          {
            OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
          },
        ],
      },
      orderBy: { occurredAt: "asc" },
      take: limit,
    });

    const claimed = [];
    for (const event of due) {
      const updated = await tx.cloudEventOutbox.updateMany({
        where: {
          id: event.id,
          publishedAt: null,
          deadLetteredAt: null,
          OR: [
            { leaseExpiresAt: null },
            { leaseExpiresAt: { lte: now } },
            { ownershipToken: null },
          ],
        },
        data: {
          leaseOwner: input.workerId,
          leaseExpiresAt,
          ownershipToken,
          attempts: { increment: 1 },
        },
      });
      if (updated.count === 1) {
        claimed.push({ ...event, ownershipToken, leaseOwner: input.workerId });
      }
    }
    return claimed;
  });
}

export async function completeCloudEvent(input: {
  id: string;
  ownershipToken: string;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const result = await prisma.cloudEventOutbox.updateMany({
    where: {
      id: input.id,
      ownershipToken: input.ownershipToken,
      publishedAt: null,
    },
    data: {
      publishedAt: now,
      lastError: null,
      leaseOwner: null,
      leaseExpiresAt: null,
      ownershipToken: null,
      reviewStatus: null,
    },
  });
  return result.count === 1;
}

export async function failCloudEvent(input: {
  id: string;
  ownershipToken: string;
  error: string;
  now?: Date;
  requireReview?: boolean;
}) {
  const now = input.now ?? new Date();
  const existing = await prisma.cloudEventOutbox.findUnique({
    where: { id: input.id },
  });
  if (!existing || existing.ownershipToken !== input.ownershipToken) {
    return false;
  }
  const attempts = existing.attempts;
  await prisma.cloudEventOutbox.updateMany({
    where: { id: input.id, ownershipToken: input.ownershipToken },
    data: {
      lastError: input.error.slice(0, 500),
      nextAttemptAt: new Date(
        now.getTime() + Math.min(3600, 2 ** Math.max(attempts, 1) * 30) * 1000,
      ),
      deadLetteredAt: attempts >= 5 ? now : null,
      reviewStatus:
        input.requireReview || attempts >= 5 ? "requires_review" : null,
      leaseOwner: null,
      leaseExpiresAt: null,
      ownershipToken: null,
    },
  });
  return true;
}

/**
 * Lease-based publisher. External calls happen outside the claim transaction.
 */
export async function publishPendingCloudEvents(
  queue: QueueProvider,
  options: { limit?: number; now?: Date; workerId?: string } = {},
) {
  const now = options.now ?? new Date();
  const workerId = options.workerId ?? `relay:${process.pid}`;
  const claimed = await claimCloudEvents({
    workerId,
    limit: options.limit ?? 50,
    now,
  });

  for (const event of claimed) {
    try {
      await queue.publish(event.topic, {
        id: event.id,
        type: event.eventType,
        version: event.schemaVersion,
        tenantId: event.tenantId,
        participantId: event.participantId,
        missionId: event.missionId,
        correlationId: event.correlationId,
        causationId: event.causationId,
        traceId: event.traceId,
        payload: event.payloadJson,
      });
      await completeCloudEvent({
        id: event.id,
        ownershipToken: event.ownershipToken!,
        now,
      });
    } catch (error) {
      await failCloudEvent({
        id: event.id,
        ownershipToken: event.ownershipToken!,
        error:
          error instanceof Error ? error.message : "PUBLISH_FAILED",
        now,
      });
    }
  }
  return { processed: claimed.length };
}

export async function getCloudEventOutboxHealth(now = new Date()) {
  const [oldestPending, repeatedFailures, expiredLeases] = await Promise.all([
    prisma.cloudEventOutbox.findFirst({
      where: { publishedAt: null, deadLetteredAt: null },
      orderBy: { occurredAt: "asc" },
      select: { id: true, occurredAt: true, eventType: true },
    }),
    prisma.cloudEventOutbox.count({
      where: {
        publishedAt: null,
        attempts: { gte: 3 },
        deadLetteredAt: null,
      },
    }),
    prisma.cloudEventOutbox.count({
      where: {
        publishedAt: null,
        leaseExpiresAt: { lt: now },
        ownershipToken: { not: null },
      },
    }),
  ]);
  return { oldestPending, repeatedFailures, expiredLeases };
}
