/**
 * Deterministic in-memory openings engine for local demo + unit proof.
 * Mirrors the Prisma-backed services without requiring a database.
 */

import { randomUUID } from "crypto";

import {
  expandSearchAreas,
  normaliseSuburbSlug,
  openingServesSuburb,
} from "@/lib/openings/geo/western-sydney";
import { NEXT_STEPS_AFTER_INTERRUPTION } from "@/lib/openings/types";

export type MemOpening = {
  id: string;
  organisationId: string;
  organisationName: string;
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
  travelBufferBeforeMinutes: number;
  travelBufferAfterMinutes: number;
  confirmationMode: "confirmed" | "requires_confirmation";
  expiresAt: Date;
  status: "published" | "withdrawn" | "expired";
};

export type MemBooking = {
  id: string;
  organisationId: string;
  openingId: string;
  participantId: string;
  status: string;
  participantChoice: Record<string, unknown>;
  disclosure: Record<string, boolean>;
  sharingConsentActive: boolean;
  placeType: string;
  suburbSlug: string;
  externalReference: string | null;
  interruptionReason: string | null;
  nextSteps: string[] | null;
  originalChoiceFrozen: Record<string, unknown>;
};

export type MemSyncEvent = {
  sequence: number;
  organisationId: string;
  eventType: string;
  externalId?: string;
  revision?: number;
  payload: Record<string, unknown>;
};

export class InMemoryOpeningsEngine {
  openings = new Map<string, MemOpening>();
  byExternal = new Map<string, string>();
  bookings = new Map<string, MemBooking>();
  events: MemSyncEvent[] = [];
  private seq = 0;

  private key(orgId: string, externalId: string) {
    return `${orgId}::${externalId}`;
  }

  private append(
    organisationId: string,
    eventType: string,
    payload: Record<string, unknown>,
    externalId?: string,
    revision?: number,
  ) {
    this.seq += 1;
    this.events.push({
      sequence: this.seq,
      organisationId,
      eventType,
      externalId,
      revision,
      payload,
    });
  }

  upsertOpening(
    organisationId: string,
    organisationName: string,
    data: Omit<
      MemOpening,
      "id" | "organisationId" | "organisationName" | "status"
    >,
  ) {
    const k = this.key(organisationId, data.externalId);
    const existingId = this.byExternal.get(k);
    if (existingId) {
      const existing = this.openings.get(existingId)!;
      if (data.revision < existing.revision) throw new Error("STALE_REVISION");
      if (data.revision === existing.revision) return { opening: existing, duplicate: true };
      const updated: MemOpening = {
        ...existing,
        ...data,
        organisationId,
        organisationName,
        status: "published",
        servesAreas: Array.from(
          new Set(
            [data.serviceAreaCode, ...data.servesAreas].map(normaliseSuburbSlug),
          ),
        ),
      };
      this.openings.set(existing.id, updated);
      this.append(organisationId, "opening.updated", updated as unknown as Record<string, unknown>, data.externalId, data.revision);
      return { opening: updated, duplicate: false };
    }
    const opening: MemOpening = {
      id: randomUUID(),
      organisationId,
      organisationName,
      status: "published",
      ...data,
      servesAreas: Array.from(
        new Set(
          [data.serviceAreaCode, ...data.servesAreas].map(normaliseSuburbSlug),
        ),
      ),
    };
    this.openings.set(opening.id, opening);
    this.byExternal.set(k, opening.id);
    this.append(organisationId, "opening.published", opening as unknown as Record<string, unknown>, data.externalId, data.revision);
    return { opening, duplicate: false };
  }

  discover(input: {
    serviceType: string;
    placeType: string;
    suburb: string;
    crossDistrict?: boolean;
    travelBufferMinutes?: number;
  }) {
    const now = new Date();
    const extra = input.travelBufferMinutes ?? 0;
    return [...this.openings.values()].filter((o) => {
      if (o.status !== "published") return false;
      if (o.expiresAt <= now) return false;
      if (o.remainingCapacity <= 0) return false;
      if (o.serviceType !== input.serviceType) return false;
      if (!o.placeTypes.includes(input.placeType)) return false;
      if (
        !openingServesSuburb(o.servesAreas, o.serviceAreaCode, input.suburb, {
          crossDistrict: input.crossDistrict ?? true,
        })
      ) {
        return false;
      }
      if (extra > 0) {
        const span = o.windowEnd.getTime() - o.windowStart.getTime();
        const needed =
          (o.travelBufferBeforeMinutes + o.travelBufferAfterMinutes + extra * 2) *
          60_000;
        if (span < needed) return false;
      }
      return true;
    });
  }

  requestBooking(input: {
    participantId: string;
    openingId: string;
    placeType: string;
    suburb: string;
    disclosure: Record<string, boolean>;
    participantChoice: Record<string, unknown>;
  }) {
    const opening = this.openings.get(input.openingId);
    if (!opening || opening.remainingCapacity <= 0) throw new Error("NO_CAPACITY");
    opening.remainingCapacity -= 1;
    const choice = { ...input.participantChoice };
    const booking: MemBooking = {
      id: randomUUID(),
      organisationId: opening.organisationId,
      openingId: opening.id,
      participantId: input.participantId,
      status: "awaiting_source_confirmation",
      participantChoice: choice,
      originalChoiceFrozen: structuredClone(choice),
      disclosure: input.disclosure,
      sharingConsentActive: true,
      placeType: input.placeType,
      suburbSlug: normaliseSuburbSlug(input.suburb),
      externalReference: null,
      interruptionReason: null,
      nextSteps: null,
    };
    this.bookings.set(booking.id, booking);
    this.append(opening.organisationId, "booking.requested", {
      bookingId: booking.id,
      status: booking.status,
    }, opening.externalId, opening.revision);
    return booking;
  }

  listRequests(organisationId: string) {
    return [...this.bookings.values()].filter(
      (b) =>
        b.organisationId === organisationId &&
        b.sharingConsentActive &&
        [
          "awaiting_source_confirmation",
          "confirmed",
          "change_proposed",
        ].includes(b.status),
    );
  }

  respond(
    organisationId: string,
    bookingId: string,
    action:
      | { action: "accept"; externalReference: string }
      | { action: "decline" }
      | { action: "cancel"; reason: string }
      | {
          action: "propose_change";
          proposedWorkerExternalId?: string;
          proposedWindowStart?: string;
        },
  ) {
    const booking = this.bookings.get(bookingId);
    if (!booking || booking.organisationId !== organisationId) {
      throw new Error("BOOKING_NOT_FOUND");
    }
    if (!booking.sharingConsentActive) throw new Error("SHARING_PERMISSION_REVOKED");
    const opening = this.openings.get(booking.openingId)!;

    if (action.action === "accept") {
      booking.status = "confirmed";
      booking.externalReference = action.externalReference;
      this.append(organisationId, "booking.accepted", {
        bookingId,
        externalReference: action.externalReference,
      });
      return booking;
    }
    if (action.action === "decline") {
      booking.status = "declined";
      opening.remainingCapacity += 1;
      this.append(organisationId, "booking.declined", { bookingId });
      return booking;
    }
    if (action.action === "cancel") {
      booking.status = "interrupted";
      booking.interruptionReason = action.reason;
      booking.nextSteps = [...NEXT_STEPS_AFTER_INTERRUPTION];
      opening.remainingCapacity += 1;
      this.append(organisationId, "booking.cancelled_by_provider", {
        bookingId,
        reason: action.reason,
        nextSteps: booking.nextSteps,
        originalChoicePreserved: booking.originalChoiceFrozen,
      });
      return booking;
    }
    booking.status = "change_proposed";
    this.append(organisationId, "booking.change_proposed", {
      bookingId,
      proposal: action,
      originalChoice: booking.originalChoiceFrozen,
    });
    return booking;
  }

  revokeSharing(participantId: string, bookingId: string) {
    const booking = this.bookings.get(bookingId);
    if (!booking || booking.participantId !== participantId) {
      throw new Error("BOOKING_NOT_FOUND");
    }
    booking.sharingConsentActive = false;
    return booking;
  }

  changes(organisationId: string, cursor = 0) {
    return this.events.filter(
      (e) => e.organisationId === organisationId && e.sequence > cursor,
    );
  }

  /** Race two concurrent holds against remainingCapacity=1. Exactly one wins. */
  raceLastPlace(openingId: string, participantA: string, participantB: string) {
    const results: Array<"won" | "lost"> = [];
    for (const participantId of [participantA, participantB]) {
      try {
        this.requestBooking({
          participantId,
          openingId,
          placeType: "home",
          suburb: "mount_druitt",
          disclosure: { preferredName: true },
          participantChoice: { requestedWindowStart: new Date().toISOString() },
        });
        results.push("won");
      } catch {
        results.push("lost");
      }
    }
    return results;
  }
}

export function buildMountDruittDemoEngine() {
  const engine = new InMemoryOpeningsEngine();
  const start = new Date(Date.now() + 24 * 3600_000);
  const end = new Date(start.getTime() + 2 * 3600_000);
  const expires = new Date(Date.now() + 72 * 3600_000);

  const stMarys = engine.upsertOpening(
    "org-st-marys",
    "St Marys Community Supports",
    {
      externalId: "sms-cs-001",
      revision: 1,
      serviceType: "community_support",
      serviceAreaCode: "st_marys",
      servesAreas: ["st_marys", "mount_druitt", "colyton"],
      placeTypes: ["home", "destination"],
      windowStart: start,
      windowEnd: end,
      timezone: "Australia/Sydney",
      totalCapacity: 1,
      remainingCapacity: 1,
      accessCapabilities: ["step_free", "aac_friendly"],
      priceCents: 8500,
      travelBufferBeforeMinutes: 15,
      travelBufferAfterMinutes: 15,
      confirmationMode: "confirmed",
      expiresAt: expires,
    },
  ).opening;

  // Transport vacancy from a second independent connection — must NOT match community_support search.
  engine.upsertOpening("org-other", "Western Sydney Transport Co", {
    externalId: "wst-tr-001",
    revision: 1,
    serviceType: "transport",
    serviceAreaCode: "mount_druitt",
    servesAreas: ["mount_druitt", "st_marys"],
    placeTypes: ["home", "destination"],
    windowStart: start,
    windowEnd: end,
    timezone: "Australia/Sydney",
    totalCapacity: 3,
    remainingCapacity: 3,
    accessCapabilities: ["wheelchair"],
    priceCents: 4500,
    travelBufferBeforeMinutes: 10,
    travelBufferAfterMinutes: 10,
    confirmationMode: "requires_confirmation",
    expiresAt: expires,
  });

  return { engine, stMarysOpeningId: stMarys.id, expandSearchAreas };
}
