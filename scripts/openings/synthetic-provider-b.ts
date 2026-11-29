#!/usr/bin/env tsx
/**
 * Synthetic provider B — Western Sydney Transport Co (independent connection).
 * Publishes transport openings only. Used to prove service-type isolation.
 *
 * Usage:
 *   OPENINGS_API_BASE=http://localhost:3000/api/v1 \
 *   OPENINGS_API_KEY=cos_... \
 *   npx tsx scripts/openings/synthetic-provider-b.ts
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
  if (!res.ok) throw new Error(`${res.status} ${JSON.stringify(body)}`);
  return body;
}

async function main() {
  const start = new Date(Date.now() + 24 * 3600_000);
  const end = new Date(start.getTime() + 90 * 60_000);
  const expires = new Date(Date.now() + 72 * 3600_000);

  const published = await call("/openings", {
    method: "PUT",
    body: JSON.stringify({
      externalId: "wst-tr-001",
      revision: Number(process.env.OPENING_REVISION ?? "1"),
      serviceType: "transport",
      serviceAreaCode: "mount_druitt",
      servesAreas: ["mount_druitt", "st_marys", "rooty_hill"],
      placeTypes: ["home", "destination"],
      windowStart: start.toISOString(),
      windowEnd: end.toISOString(),
      timezone: "Australia/Sydney",
      totalCapacity: 2,
      remainingCapacity: 2,
      accessCapabilities: ["wheelchair", "hoist"],
      priceCents: 4500,
      currency: "AUD",
      travelBufferBeforeMinutes: 10,
      travelBufferAfterMinutes: 10,
      travelTerms: "Door-to-door within Western Sydney",
      confirmationMode: "requires_confirmation",
      lastConfirmedAt: null,
      expiresAt: expires.toISOString(),
    }),
  });
  console.log("Published transport opening:", published.data?.opening?.externalId);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
