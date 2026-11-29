import type { Prisma } from "@prisma/client";
import { randomUUID } from "crypto";

import { appendCloudEvent } from "@/lib/platform/event-outbox-service";

export async function appendOpeningSyncEvent(
  tx: Prisma.TransactionClient,
  input: {
    organisationId: string;
    eventType: string;
    externalId?: string;
    revision?: number;
    payload: Record<string, unknown>;
    tenantId?: string;
    participantId?: string;
  },
) {
  const event = await tx.openingSyncEvent.create({
    data: {
      id: randomUUID(),
      organisationId: input.organisationId,
      eventType: input.eventType,
      externalId: input.externalId,
      revision: input.revision,
      payloadJson: input.payload as Prisma.InputJsonValue,
    },
  });

  if (input.tenantId) {
    await appendCloudEvent(tx, {
      id: randomUUID(),
      type: `mapable.openings.${input.eventType}`,
      version: 1,
      occurredAt: new Date().toISOString(),
      tenantId: input.tenantId,
      participantId: input.participantId,
      sourceModule: "service_openings",
      sourceEntityId: input.externalId ?? event.id,
      correlationId: randomUUID(),
      traceId: randomUUID(),
      topic: `openings.${input.organisationId}`,
      payload: {
        sequence: Number(event.sequence),
        eventType: input.eventType,
        organisationId: input.organisationId,
        ...input.payload,
      },
    });
  }

  return event;
}

export async function listOpeningChanges(
  organisationId: string,
  cursor: bigint | null,
  limit: number,
  prisma: Prisma.TransactionClient | typeof import("@/lib/prisma").prisma,
) {
  const events = await prisma.openingSyncEvent.findMany({
    where: {
      organisationId,
      ...(cursor != null ? { sequence: { gt: cursor } } : {}),
    },
    orderBy: { sequence: "asc" },
    take: limit + 1,
  });
  const hasMore = events.length > limit;
  const page = hasMore ? events.slice(0, limit) : events;
  const nextCursor =
    page.length > 0 ? page[page.length - 1]!.sequence.toString() : null;
  return {
    events: page.map((e) => ({
      sequence: e.sequence.toString(),
      eventType: e.eventType,
      externalId: e.externalId,
      revision: e.revision,
      payload: e.payloadJson,
      occurredAt: e.occurredAt.toISOString(),
    })),
    nextCursor: hasMore ? nextCursor : null,
    hasMore,
  };
}
