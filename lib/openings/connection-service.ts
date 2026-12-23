import type { OpeningConnectionMode, Prisma } from "@prisma/client";
import { randomUUID } from "crypto";

import { prisma } from "@/lib/prisma";

export async function ensureOpeningConnection(
  organisationId: string,
  options: {
    apiClientId?: string | null;
    mode?: OpeningConnectionMode;
  } = {},
  tx: Prisma.TransactionClient | typeof prisma = prisma,
) {
  return tx.providerOpeningConnection.upsert({
    where: { organisationId },
    create: {
      id: randomUUID(),
      organisationId,
      apiClientId: options.apiClientId ?? null,
      mode: options.mode ?? "bidirectional",
    },
    update: {
      ...(options.apiClientId !== undefined
        ? { apiClientId: options.apiClientId }
        : {}),
      ...(options.mode ? { mode: options.mode } : {}),
    },
  });
}

export async function markSyncSuccess(organisationId: string) {
  await ensureOpeningConnection(organisationId);
  return prisma.providerOpeningConnection.update({
    where: { organisationId },
    data: {
      lastSuccessfulSyncAt: new Date(),
      lastRejectedReason: null,
    },
  });
}

export async function markSyncRejected(
  organisationId: string,
  reason: string,
) {
  await ensureOpeningConnection(organisationId);
  return prisma.providerOpeningConnection.update({
    where: { organisationId },
    data: {
      lastRejectedUpdateAt: new Date(),
      lastRejectedReason: reason.slice(0, 500),
    },
  });
}

export async function refreshAttentionCount(organisationId: string) {
  const count = await prisma.openingBooking.count({
    where: {
      organisationId,
      status: {
        in: [
          "awaiting_source_confirmation",
          "change_proposed",
          "interrupted",
        ],
      },
    },
  });
  await ensureOpeningConnection(organisationId);
  return prisma.providerOpeningConnection.update({
    where: { organisationId },
    data: { bookingsNeedingAttention: count },
  });
}

export async function getConnectionHealth(organisationId: string) {
  await ensureOpeningConnection(organisationId);
  return prisma.providerOpeningConnection.findUniqueOrThrow({
    where: { organisationId },
  });
}
