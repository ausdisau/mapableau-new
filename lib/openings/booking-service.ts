import type { Prisma } from "@prisma/client";
import { randomUUID } from "crypto";

import {
  assertServiceOpeningsEnabled,
  serviceOpeningsConfig,
} from "@/lib/config/service-openings";
import {
  ensureOpeningConnection,
  refreshAttentionCount,
} from "@/lib/openings/connection-service";
import { normaliseSuburbSlug } from "@/lib/openings/geo/western-sydney";
import { appendOpeningSyncEvent } from "@/lib/openings/sync-feed";
import {
  NEXT_STEPS_AFTER_INTERRUPTION,
  type PartnerBookingResponse,
} from "@/lib/openings/types";
import { prisma } from "@/lib/prisma";

export type DisclosureFields = {
  accessibilitySummary: boolean;
  preferredName: boolean;
  contactPhone: boolean;
  placeLabel: boolean;
  supportNotes: boolean;
};

export type ParticipantChoice = {
  requestedWindowStart: string;
  requestedWindowEnd: string;
  accessCapabilities: string[];
  acceptedPriceCents?: number | null;
};

function assertSharingActive(active: boolean) {
  if (!active) throw new Error("SHARING_PERMISSION_REVOKED");
}

/**
 * Atomically hold the last place on an opening and create a booking request
 * in awaiting_source_confirmation until the partner roster acknowledges.
 */
export async function requestOpeningBooking(input: {
  participantId: string;
  openingId: string;
  placeType: string;
  placeLabel?: string;
  suburb: string;
  disclosure: DisclosureFields;
  participantChoice: ParticipantChoice;
  tenantId?: string;
}) {
  assertServiceOpeningsEnabled();
  const holdMs = serviceOpeningsConfig.holdTtlMinutes * 60_000;
  const now = new Date();

  const booking = await prisma.$transaction(async (tx) => {
    // Conditional capacity decrement — loses the race cleanly when last place gone.
    const updated = await tx.serviceOpening.updateMany({
      where: {
        id: input.openingId,
        status: "published",
        expiresAt: { gt: now },
        remainingCapacity: { gt: 0 },
      },
      data: { remainingCapacity: { decrement: 1 } },
    });
    if (updated.count !== 1) {
      throw new Error("NO_CAPACITY");
    }

    const opening = await tx.serviceOpening.findUniqueOrThrow({
      where: { id: input.openingId },
    });

    if (opening.serviceType === "transport" && input.placeType === "home") {
      // transport openings may still serve home pickups — allowed when placeTypes includes home
    }
    if (!opening.placeTypes.includes(input.placeType)) {
      throw new Error("PLACE_TYPE_NOT_SUPPORTED");
    }

    const disclosureSnapshot = {
      fields: input.disclosure,
      capturedAt: now.toISOString(),
    };

    const row = await tx.openingBooking.create({
      data: {
        id: randomUUID(),
        organisationId: opening.organisationId,
        openingId: opening.id,
        participantId: input.participantId,
        status: "awaiting_source_confirmation",
        participantChoiceJson: {
          ...input.participantChoice,
          serviceType: opening.serviceType,
          openingExternalId: opening.externalId,
          openingRevision: opening.revision,
          placeType: input.placeType,
          suburb: normaliseSuburbSlug(input.suburb),
        } as Prisma.InputJsonValue,
        disclosureSnapshotJson: disclosureSnapshot as Prisma.InputJsonValue,
        sharingConsentActive: true,
        placeType: input.placeType,
        placeLabel: input.placeLabel,
        suburbSlug: normaliseSuburbSlug(input.suburb),
        holdExpiresAt: new Date(now.getTime() + holdMs),
      },
    });

    await appendOpeningSyncEvent(tx, {
      organisationId: opening.organisationId,
      eventType: "booking.requested",
      externalId: opening.externalId,
      revision: opening.revision,
      payload: {
        bookingId: row.id,
        status: row.status,
        openingExternalId: opening.externalId,
        participantChoice: input.participantChoice,
        disclosure: input.disclosure,
        placeType: input.placeType,
        suburb: row.suburbSlug,
      },
      tenantId: input.tenantId,
      participantId: input.participantId,
    });

    await ensureOpeningConnection(opening.organisationId, {}, tx);
    return row;
  });

  await refreshAttentionCount(booking.organisationId);
  return serializeBooking(booking);
}

export async function listBookingRequestsForOrg(organisationId: string) {
  assertServiceOpeningsEnabled();
  const rows = await prisma.openingBooking.findMany({
    where: {
      organisationId,
      status: {
        in: [
          "awaiting_source_confirmation",
          "change_proposed",
          "confirmed",
          "held",
        ],
      },
      sharingConsentActive: true,
    },
    include: {
      opening: true,
      changeProposals: {
        where: { status: "pending_participant" },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((row) => ({
    ...serializeBooking(row),
    openingExternalId: row.opening.externalId,
    openingRevision: row.opening.revision,
    pendingChange: row.changeProposals[0]
      ? {
          id: row.changeProposals[0].id,
          proposedWorkerExternalId:
            row.changeProposals[0].proposedWorkerExternalId,
          proposedWindowStart:
            row.changeProposals[0].proposedWindowStart?.toISOString() ?? null,
          proposedWindowEnd:
            row.changeProposals[0].proposedWindowEnd?.toISOString() ?? null,
          proposedPriceCents: row.changeProposals[0].proposedPriceCents,
          proposedAccessCapabilities:
            row.changeProposals[0].proposedAccessCapabilities,
          providerNote: row.changeProposals[0].providerNote,
        }
      : null,
  }));
}

export async function applyPartnerBookingResponse(input: {
  organisationId: string;
  bookingId: string;
  response: PartnerBookingResponse;
  tenantId?: string;
}) {
  assertServiceOpeningsEnabled();

  const result = await prisma.$transaction(async (tx) => {
    const booking = await tx.openingBooking.findFirst({
      where: {
        id: input.bookingId,
        organisationId: input.organisationId,
      },
      include: { opening: true },
    });
    if (!booking) throw new Error("BOOKING_NOT_FOUND");
    assertSharingActive(booking.sharingConsentActive);

    const action = input.response.action;

    if (action === "accept") {
      if (
        booking.status !== "awaiting_source_confirmation" &&
        booking.status !== "held" &&
        booking.status !== "change_proposed"
      ) {
        throw new Error("INVALID_STATUS_FOR_ACCEPT");
      }
      const updated = await tx.openingBooking.update({
        where: { id: booking.id },
        data: {
          status: "confirmed",
          externalReference: input.response.externalReference,
          providerNote: input.response.note,
          holdExpiresAt: null,
        },
      });
      await appendOpeningSyncEvent(tx, {
        organisationId: input.organisationId,
        eventType: "booking.accepted",
        externalId: booking.opening.externalId,
        revision: booking.opening.revision,
        payload: {
          bookingId: booking.id,
          externalReference: input.response.externalReference,
        },
        tenantId: input.tenantId,
        participantId: booking.participantId,
      });
      return updated;
    }

    if (action === "decline") {
      const updated = await releaseHoldAndUpdate(tx, booking, {
        status: "declined",
        providerNote: input.response.note,
      });
      await appendOpeningSyncEvent(tx, {
        organisationId: input.organisationId,
        eventType: "booking.declined",
        externalId: booking.opening.externalId,
        payload: { bookingId: booking.id },
        tenantId: input.tenantId,
        participantId: booking.participantId,
      });
      return updated;
    }

    if (action === "cancel") {
      const updated = await releaseHoldAndUpdate(tx, booking, {
        status: "interrupted",
        interruptionReason: input.response.reason,
        nextStepsOfferedJson: [
          ...NEXT_STEPS_AFTER_INTERRUPTION,
        ] as unknown as Prisma.InputJsonValue,
        providerNote: input.response.reason,
      });
      await appendOpeningSyncEvent(tx, {
        organisationId: input.organisationId,
        eventType: "booking.cancelled_by_provider",
        externalId: booking.opening.externalId,
        payload: {
          bookingId: booking.id,
          reason: input.response.reason,
          nextSteps: NEXT_STEPS_AFTER_INTERRUPTION,
          participantChoicePreserved: booking.participantChoiceJson,
        },
        tenantId: input.tenantId,
        participantId: booking.participantId,
      });
      return updated;
    }

    // propose_change — never silently overwrite participant choice
    const proposal = await tx.openingChangeProposal.create({
      data: {
        id: randomUUID(),
        openingBookingId: booking.id,
        status: "pending_participant",
        proposedWorkerExternalId: input.response.proposedWorkerExternalId,
        proposedWindowStart: input.response.proposedWindowStart
          ? new Date(input.response.proposedWindowStart)
          : null,
        proposedWindowEnd: input.response.proposedWindowEnd
          ? new Date(input.response.proposedWindowEnd)
          : null,
        proposedPriceCents: input.response.proposedPriceCents,
        proposedAccessCapabilities:
          input.response.proposedAccessCapabilities ?? [],
        providerNote: input.response.note,
      },
    });
    const updated = await tx.openingBooking.update({
      where: { id: booking.id },
      data: {
        status: "change_proposed",
        providerNote: input.response.note,
      },
    });
    await appendOpeningSyncEvent(tx, {
      organisationId: input.organisationId,
      eventType: "booking.change_proposed",
      externalId: booking.opening.externalId,
      payload: {
        bookingId: booking.id,
        proposalId: proposal.id,
        originalChoice: booking.participantChoiceJson,
        proposal: {
          proposedWorkerExternalId: proposal.proposedWorkerExternalId,
          proposedWindowStart: proposal.proposedWindowStart?.toISOString(),
          proposedWindowEnd: proposal.proposedWindowEnd?.toISOString(),
          proposedPriceCents: proposal.proposedPriceCents,
          proposedAccessCapabilities: proposal.proposedAccessCapabilities,
        },
      },
      tenantId: input.tenantId,
      participantId: booking.participantId,
    });
    return updated;
  });

  await refreshAttentionCount(input.organisationId);
  return serializeBooking(result);
}

export async function decideChangeProposal(input: {
  participantId: string;
  bookingId: string;
  accept: boolean;
  note?: string;
  tenantId?: string;
}) {
  assertServiceOpeningsEnabled();
  const booking = await prisma.$transaction(async (tx) => {
    const row = await tx.openingBooking.findFirst({
      where: { id: input.bookingId, participantId: input.participantId },
      include: {
        opening: true,
        changeProposals: {
          where: { status: "pending_participant" },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
    });
    if (!row) throw new Error("BOOKING_NOT_FOUND");
    const proposal = row.changeProposals[0];
    if (!proposal) throw new Error("NO_PENDING_PROPOSAL");

    await tx.openingChangeProposal.update({
      where: { id: proposal.id },
      data: {
        status: input.accept
          ? "accepted_by_participant"
          : "rejected_by_participant",
        participantDecisionNote: input.note,
        decidedAt: new Date(),
      },
    });

    // Participant choice record is preserved either way; accepted proposals
    // are layered as an amendment without deleting the original snapshot.
    const updated = await tx.openingBooking.update({
      where: { id: row.id },
      data: {
        status: input.accept
          ? "awaiting_source_confirmation"
          : "awaiting_source_confirmation",
        participantChoiceJson: input.accept
          ? ({
              ...(row.participantChoiceJson as Record<string, unknown>),
              amendments: [
                ...((
                  (row.participantChoiceJson as { amendments?: unknown[] })
                    .amendments ?? []
                ) as unknown[]),
                {
                  proposalId: proposal.id,
                  acceptedAt: new Date().toISOString(),
                  proposedWorkerExternalId: proposal.proposedWorkerExternalId,
                  proposedWindowStart:
                    proposal.proposedWindowStart?.toISOString(),
                  proposedWindowEnd: proposal.proposedWindowEnd?.toISOString(),
                  proposedPriceCents: proposal.proposedPriceCents,
                  proposedAccessCapabilities:
                    proposal.proposedAccessCapabilities,
                },
              ],
              originalChoicePreserved: true,
            } as Prisma.InputJsonValue)
          : row.participantChoiceJson,
      },
    });

    await appendOpeningSyncEvent(tx, {
      organisationId: row.organisationId,
      eventType: input.accept
        ? "booking.change_accepted"
        : "booking.change_rejected",
      externalId: row.opening.externalId,
      payload: {
        bookingId: row.id,
        proposalId: proposal.id,
        originalChoicePreserved: true,
      },
      tenantId: input.tenantId,
      participantId: input.participantId,
    });

    return updated;
  });

  await refreshAttentionCount(booking.organisationId);
  return serializeBooking(booking);
}

export async function revokeSharingPermission(input: {
  participantId: string;
  bookingId: string;
}) {
  assertServiceOpeningsEnabled();
  const booking = await prisma.openingBooking.findFirst({
    where: { id: input.bookingId, participantId: input.participantId },
  });
  if (!booking) throw new Error("BOOKING_NOT_FOUND");
  const updated = await prisma.openingBooking.update({
    where: { id: booking.id },
    data: { sharingConsentActive: false },
  });
  return serializeBooking(updated);
}

export async function confirmBookingAsStaff(input: {
  organisationId: string;
  bookingId: string;
  externalReference: string;
  actorUserId: string;
}) {
  // Explicit staff confirmation for read-only integrations.
  return applyPartnerBookingResponse({
    organisationId: input.organisationId,
    bookingId: input.bookingId,
    response: {
      action: "accept",
      externalReference: input.externalReference,
      note: `Staff-confirmed by ${input.actorUserId}`,
    },
  });
}

export async function getParticipantBooking(input: {
  participantId: string;
  bookingId: string;
}) {
  const row = await prisma.openingBooking.findFirst({
    where: { id: input.bookingId, participantId: input.participantId },
    include: {
      opening: true,
      changeProposals: { orderBy: { createdAt: "desc" } },
    },
  });
  if (!row) throw new Error("BOOKING_NOT_FOUND");
  return {
    ...serializeBooking(row),
    opening: row.opening,
    changeProposals: row.changeProposals,
    participantChoice: row.participantChoiceJson,
    nextSteps: row.nextStepsOfferedJson,
  };
}

async function releaseHoldAndUpdate(
  tx: Prisma.TransactionClient,
  booking: {
    id: string;
    openingId: string;
    status: string;
  },
  data: Prisma.OpeningBookingUpdateInput,
) {
  if (
    booking.status === "awaiting_source_confirmation" ||
    booking.status === "held" ||
    booking.status === "confirmed" ||
    booking.status === "change_proposed"
  ) {
    await tx.serviceOpening.update({
      where: { id: booking.openingId },
      data: { remainingCapacity: { increment: 1 } },
    });
  }
  return tx.openingBooking.update({
    where: { id: booking.id },
    data,
  });
}

function serializeBooking(row: {
  id: string;
  organisationId: string;
  openingId: string;
  participantId: string;
  status: string;
  placeType: string;
  placeLabel: string | null;
  suburbSlug: string;
  externalReference: string | null;
  holdExpiresAt: Date | null;
  interruptionReason: string | null;
  nextStepsOfferedJson: Prisma.JsonValue | null;
  providerNote: string | null;
  sharingConsentActive: boolean;
  participantChoiceJson: Prisma.JsonValue;
  disclosureSnapshotJson: Prisma.JsonValue;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    organisationId: row.organisationId,
    openingId: row.openingId,
    participantId: row.participantId,
    status: row.status,
    placeType: row.placeType,
    placeLabel: row.placeLabel,
    suburbSlug: row.suburbSlug,
    externalReference: row.externalReference,
    holdExpiresAt: row.holdExpiresAt?.toISOString() ?? null,
    interruptionReason: row.interruptionReason,
    nextSteps: row.nextStepsOfferedJson,
    providerNote: row.providerNote,
    sharingConsentActive: row.sharingConsentActive,
    participantChoice: row.participantChoiceJson,
    disclosure: row.disclosureSnapshotJson,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    statusLabel:
      row.status === "awaiting_source_confirmation"
        ? "Awaiting provider confirmation"
        : row.status === "interrupted"
          ? "Booking interrupted"
          : row.status.replace(/_/g, " "),
  };
}
