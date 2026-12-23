#!/usr/bin/env tsx
/**
 * Synthetic provider A — St Marys Community Supports roster connector.
 * Publishes community_support openings that serve Mount Druitt.
 *
 * Usage:
 *   MAPABLE_SERVICE_OPENINGS_ENABLED=true \
 *   MAPABLE_DEVELOPER_PLATFORM_ENABLED=true \
 *   OPENINGS_API_BASE=http://localhost:3000/api/v1 \
 *   OPENINGS_API_KEY=cos_... \
 *   npx tsx scripts/openings/synthetic-provider-a.ts
 */

const base = process.env.OPENINGS_API_BASE ?? "http://localhost:3000/api/v1";
const key = process.env.OPENINGS_API_KEY;

async function call(path: string, init?: RequestInit) {
  if (!key) throw new Error("OPENINGS_API_KEY required");
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      "x-api-key": key,
      ...(init?.headers ?? {}),
    },
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(`${res.status} ${JSON.stringify(body)}`);
  }
  return body;
}

async function main() {
  const start = new Date(Date.now() + 24 * 3600_000);
  const end = new Date(start.getTime() + 2 * 3600_000);
  const expires = new Date(Date.now() + 72 * 3600_000);

  const published = await call("/openings", {
    method: "PUT",
    body: JSON.stringify({
      externalId: "sms-cs-001",
      revision: Number(process.env.OPENING_REVISION ?? "1"),
      serviceType: "community_support",
      serviceAreaCode: "st_marys",
      servesAreas: ["st_marys", "mount_druitt", "colyton"],
      placeTypes: ["home", "destination"],
      windowStart: start.toISOString(),
      windowEnd: end.toISOString(),
      timezone: "Australia/Sydney",
      totalCapacity: 1,
      remainingCapacity: 1,
      accessCapabilities: ["step_free", "aac_friendly"],
      priceCents: 8500,
      currency: "AUD",
      travelBufferBeforeMinutes: 15,
      travelBufferAfterMinutes: 15,
      travelTerms: "Includes travel within Mount Druitt and St Marys",
      confirmationMode: "confirmed",
      lastConfirmedAt: new Date().toISOString(),
      expiresAt: expires.toISOString(),
    }),
  });
  console.log("Published:", published.data?.opening?.externalId ?? published);

  const changes = await call("/openings/changes?limit=20");
  console.log("Change feed events:", changes.data?.events?.length ?? 0);

  if (process.env.POLL_BOOKINGS === "true") {
    const requests = await call("/booking-requests");
    const pending = (requests.data?.requests ?? []).filter(
      (r: { status: string }) => r.status === "awaiting_source_confirmation",
    );
    for (const booking of pending) {
      const accepted = await call(
        `/booking-requests/${booking.id}/respond`,
        {
          method: "POST",
          body: JSON.stringify({
            action: "accept",
            externalReference: `sms-roster-${Date.now()}`,
          }),
        },
      );
      console.log("Accepted:", accepted.data?.booking?.id);
    }
  }

  if (process.env.CANCEL_BOOKING_ID) {
    const cancelled = await call(
      `/booking-requests/${process.env.CANCEL_BOOKING_ID}/respond`,
      {
        method: "POST",
        body: JSON.stringify({
          action: "cancel",
          reason: "Worker unavailable in source roster",
        }),
      },
    );
    console.log("Cancelled:", cancelled.data?.booking?.status);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
