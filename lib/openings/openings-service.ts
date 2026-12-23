import type { OpeningSourceKind, Prisma } from "@prisma/client";
import { randomUUID } from "crypto";

import { assertServiceOpeningsEnabled } from "@/lib/config/service-openings";
import {
  ensureOpeningConnection,
  markSyncRejected,
  markSyncSuccess,
} from "@/lib/openings/connection-service";
import { normaliseSuburbSlug } from "@/lib/openings/geo/western-sydney";
import { appendOpeningSyncEvent } from "@/lib/openings/sync-feed";
import type { OpeningUpsertInput } from "@/lib/openings/types";
import { prisma } from "@/lib/prisma";

function toOpeningDto(row: {
  id: string;
  organisationId: string;
  externalId: string;
  revision: number;
  serviceType: string;
  serviceAreaCode: string;
  servesAreas: string[];
  placeTypes: string[];
  windowStart: Date;
  windowEnd: Date;
  timezone: string;
  totalCapacity: number;
  remainingCapacity: number;
  accessCapabilities: string[];
  priceCents: number | null;
  currency: string;
  travelBufferBeforeMinutes: number;
  travelBufferAfterMinutes: number;
  travelTerms: string | null;
  confirmationMode: string;
  lastConfirmedAt: Date | null;
  expiresAt: Date;
  status: string;
  sourceKind: string;
}) {
  return {
    id: row.id,
    organisationId: row.organisationId,
    externalId: row.externalId,
    revision: row.revision,
    serviceType: row.serviceType,
    serviceAreaCode: row.serviceAreaCode,
    servesAreas: row.servesAreas,
    placeTypes: row.placeTypes,
    windowStart: row.windowStart.toISOString(),
    windowEnd: row.windowEnd.toISOString(),
    timezone: row.timezone,
    totalCapacity: row.totalCapacity,
    remainingCapacity: row.remainingCapacity,
    accessCapabilities: row.accessCapabilities,
    priceCents: row.priceCents,
    currency: row.currency,
    travelBufferBeforeMinutes: row.travelBufferBeforeMinutes,
    travelBufferAfterMinutes: row.travelBufferAfterMinutes,
    travelTerms: row.travelTerms,
    confirmationMode: row.confirmationMode,
    lastConfirmedAt: row.lastConfirmedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt.toISOString(),
    status: row.status,
    sourceKind: row.sourceKind,
    availabilityLabel:
      row.confirmationMode === "requires_confirmation"
        ? ("requires_confirmation" as const)
        : row.remainingCapacity <= 0
          ? ("full" as const)
          : ("available" as const),
  };
}

export async function upsertOpening(input: {
  organisationId: string;
  data: OpeningUpsertInput;
  sourceKind?: OpeningSourceKind;
  tenantId?: string;
}) {
  assertServiceOpeningsEnabled();
  const { data } = input;
  const windowStart = new Date(data.windowStart);
  const windowEnd = new Date(data.windowEnd);
  const expiresAt = new Date(data.expiresAt);

  if (!(windowEnd > windowStart)) {
    throw new Error("INVALID_WINDOW");
  }
  if (!(expiresAt > new Date())) {
    throw new Error("OPENING_ALREADY_EXPIRED");
  }

  const remainingCapacity =
    data.remainingCapacity ?? data.totalCapacity;
  if (remainingCapacity > data.totalCapacity) {
    throw new Error("REMAINING_EXCEEDS_TOTAL");
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.serviceOpening.findUnique({
        where: {
          organisationId_externalId: {
            organisationId: input.organisationId,
            externalId: data.externalId,
          },
        },
      });

      if (existing && data.revision < existing.revision) {
        throw new Error("STALE_REVISION");
      }
      if (existing && data.revision === existing.revision) {
        // Duplicate-safe: identical revision is a no-op success.
        return { opening: existing, duplicate: true as const };
      }

      const servesAreas = Array.from(
        new Set(
          [data.serviceAreaCode, ...data.servesAreas].map(normaliseSuburbSlug),
        ),
      );

      const opening = existing
        ? await tx.serviceOpening.update({
            where: { id: existing.id },
            data: {
              revision: data.revision,
              serviceType: data.serviceType,
              serviceAreaCode: normaliseSuburbSlug(data.serviceAreaCode),
              servesAreas,
              placeTypes: data.placeTypes,
              windowStart,
              windowEnd,
              timezone: data.timezone,
              totalCapacity: data.totalCapacity,
              remainingCapacity,
              accessCapabilities: data.accessCapabilities,
              priceCents: data.priceCents ?? null,
              currency: data.currency,
              travelBufferBeforeMinutes: data.travelBufferBeforeMinutes,
              travelBufferAfterMinutes: data.travelBufferAfterMinutes,
              travelTerms: data.travelTerms ?? null,
              confirmationMode: data.confirmationMode,
              lastConfirmedAt: data.lastConfirmedAt
                ? new Date(data.lastConfirmedAt)
                : null,
              expiresAt,
              status: "published",
              sourceKind: input.sourceKind ?? existing.sourceKind,
            },
          })
        : await tx.serviceOpening.create({
            data: {
              id: randomUUID(),
              organisationId: input.organisationId,
              externalId: data.externalId,
              revision: data.revision,
              serviceType: data.serviceType,
              serviceAreaCode: normaliseSuburbSlug(data.serviceAreaCode),
              servesAreas,
              placeTypes: data.placeTypes,
              windowStart,
              windowEnd,
              timezone: data.timezone,
              totalCapacity: data.totalCapacity,
              remainingCapacity,
              accessCapabilities: data.accessCapabilities,
              priceCents: data.priceCents ?? null,
              currency: data.currency,
              travelBufferBeforeMinutes: data.travelBufferBeforeMinutes,
              travelBufferAfterMinutes: data.travelBufferAfterMinutes,
              travelTerms: data.travelTerms ?? null,
              confirmationMode: data.confirmationMode,
              lastConfirmedAt: data.lastConfirmedAt
                ? new Date(data.lastConfirmedAt)
                : null,
              expiresAt,
              status: "published",
              sourceKind: input.sourceKind ?? "partner_api",
            },
          });

      await appendOpeningSyncEvent(tx, {
        organisationId: input.organisationId,
        eventType: existing ? "opening.updated" : "opening.published",
        externalId: opening.externalId,
        revision: opening.revision,
        payload: toOpeningDto(opening),
        tenantId: input.tenantId,
      });

      await ensureOpeningConnection(input.organisationId, {}, tx);
      return { opening, duplicate: false as const };
    });

    await markSyncSuccess(input.organisationId);
    return {
      ...toOpeningDto(result.opening),
      duplicate: result.duplicate,
    };
  } catch (error) {
    const reason =
      error instanceof Error ? error.message : "OPENING_UPSERT_FAILED";
    await markSyncRejected(input.organisationId, reason);
    throw error;
  }
}

export async function withdrawOpening(input: {
  organisationId: string;
  externalId: string;
  revision: number;
  tenantId?: string;
}) {
  assertServiceOpeningsEnabled();
  try {
    const opening = await prisma.$transaction(async (tx) => {
      const existing = await tx.serviceOpening.findUnique({
        where: {
          organisationId_externalId: {
            organisationId: input.organisationId,
            externalId: input.externalId,
          },
        },
      });
      if (!existing) throw new Error("OPENING_NOT_FOUND");
      if (input.revision < existing.revision) throw new Error("STALE_REVISION");

      const updated = await tx.serviceOpening.update({
        where: { id: existing.id },
        data: {
          status: "withdrawn",
          revision: Math.max(input.revision, existing.revision),
          remainingCapacity: 0,
        },
      });

      await appendOpeningSyncEvent(tx, {
        organisationId: input.organisationId,
        eventType: "opening.withdrawn",
        externalId: updated.externalId,
        revision: updated.revision,
        payload: toOpeningDto(updated),
        tenantId: input.tenantId,
      });

      return updated;
    });
    await markSyncSuccess(input.organisationId);
    return toOpeningDto(opening);
  } catch (error) {
    const reason =
      error instanceof Error ? error.message : "OPENING_WITHDRAW_FAILED";
    await markSyncRejected(input.organisationId, reason);
    throw error;
  }
}

export async function listOrganisationOpenings(organisationId: string) {
  assertServiceOpeningsEnabled();
  const rows = await prisma.serviceOpening.findMany({
    where: { organisationId },
    orderBy: { windowStart: "asc" },
  });
  return rows.map(toOpeningDto);
}

export { toOpeningDto };
