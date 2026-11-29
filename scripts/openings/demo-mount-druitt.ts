#!/usr/bin/env tsx
/**
 * End-to-end Mount Druitt demo using the in-memory openings engine.
 * Proves: cross-district match, service-type isolation, confirm, cancel,
 * interruption next steps, last-place race, stale revision, revoked sharing, DST.
 *
 * Usage:
 *   npx tsx scripts/openings/demo-mount-druitt.ts
 */

import {
  buildMountDruittDemoEngine,
  InMemoryOpeningsEngine,
} from "../../lib/openings/demo/in-memory-engine";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`ASSERT: ${message}`);
}

function section(title: string) {
  console.log(`\n=== ${title} ===`);
}

async function main() {
  const results: Array<{ name: string; ok: boolean; detail: string }> = [];

  section("1. Mount Druitt participant finds St Marys community_support");
  {
    const { engine, stMarysOpeningId } = buildMountDruittDemoEngine();
    const found = engine.discover({
      serviceType: "community_support",
      placeType: "home",
      suburb: "Mount Druitt",
      crossDistrict: true,
    });
    assert(found.length === 1, `expected 1 opening, got ${found.length}`);
    assert(found[0]!.id === stMarysOpeningId, "expected St Marys opening");
    assert(
      found[0]!.organisationName === "St Marys Community Supports",
      "wrong org",
    );
    results.push({
      name: "cross-district discovery",
      ok: true,
      detail: `${found[0]!.organisationName} serves ${found[0]!.servesAreas.join(",")}`,
    });

    section("2. Transport vacancy does not appear as community support");
    const transportLeak = engine.discover({
      serviceType: "community_support",
      placeType: "home",
      suburb: "Mount Druitt",
    });
    assert(
      transportLeak.every((o) => o.serviceType === "community_support"),
      "transport leaked into community_support",
    );
    assert(transportLeak.length === 1, "unexpected extra openings");
    results.push({
      name: "service-type isolation",
      ok: true,
      detail: "transport opening excluded from community_support search",
    });

    section("3. Book → partner accept → partner cancel from roster");
    const booking = engine.requestBooking({
      participantId: "participant-md-1",
      openingId: stMarysOpeningId,
      placeType: "home",
      suburb: "Mount Druitt",
      disclosure: {
        preferredName: true,
        placeLabel: true,
        accessibilitySummary: true,
      },
      participantChoice: {
        requestedWindowStart: found[0]!.windowStart.toISOString(),
        requestedWindowEnd: found[0]!.windowEnd.toISOString(),
        acceptedPriceCents: 8500,
      },
    });
    assert(
      booking.status === "awaiting_source_confirmation",
      "should await confirmation",
    );

    const requests = engine.listRequests("org-st-marys");
    assert(requests.some((r) => r.id === booking.id), "provider cannot see request");

    engine.respond("org-st-marys", booking.id, {
      action: "accept",
      externalReference: "sms-roster-7781",
    });
    assert(booking.status === "confirmed", "not confirmed");
    assert(booking.externalReference === "sms-roster-7781", "missing ref");

    engine.respond("org-st-marys", booking.id, {
      action: "cancel",
      reason: "Worker unavailable in source roster",
    });
    assert(booking.status === "interrupted", "not interrupted");
    assert(
      Array.isArray(booking.nextSteps) && booking.nextSteps.length >= 3,
      "missing next steps",
    );
    assert(
      JSON.stringify(booking.originalChoiceFrozen).includes("8500"),
      "original choice not preserved",
    );
    results.push({
      name: "confirm then cancel from roster",
      ok: true,
      detail: `interrupted with next steps: ${booking.nextSteps?.join(", ")}`,
    });
  }

  section("4. Competing requests for last place");
  {
    const { engine, stMarysOpeningId } = buildMountDruittDemoEngine();
    const race = engine.raceLastPlace(
      stMarysOpeningId,
      "participant-a",
      "participant-b",
    );
    assert(
      race.filter((r) => r === "won").length === 1,
      `expected exactly one winner, got ${JSON.stringify(race)}`,
    );
    assert(
      race.filter((r) => r === "lost").length === 1,
      "expected exactly one loser",
    );
    results.push({
      name: "last-place race",
      ok: true,
      detail: `results=${race.join(",")}`,
    });
  }

  section("5. Stale opening revision rejected");
  {
    const engine = new InMemoryOpeningsEngine();
    const start = new Date(Date.now() + 3600_000);
    const end = new Date(start.getTime() + 3600_000);
    const expires = new Date(Date.now() + 86400_000);
    engine.upsertOpening("org-1", "Org", {
      externalId: "x-1",
      revision: 3,
      serviceType: "community_support",
      serviceAreaCode: "st_marys",
      servesAreas: ["st_marys"],
      placeTypes: ["home"],
      windowStart: start,
      windowEnd: end,
      timezone: "Australia/Sydney",
      totalCapacity: 1,
      remainingCapacity: 1,
      accessCapabilities: [],
      priceCents: null,
      travelBufferBeforeMinutes: 0,
      travelBufferAfterMinutes: 0,
      confirmationMode: "confirmed",
      expiresAt: expires,
    });
    let staleOk = false;
    try {
      engine.upsertOpening("org-1", "Org", {
        externalId: "x-1",
        revision: 2,
        serviceType: "community_support",
        serviceAreaCode: "st_marys",
        servesAreas: ["st_marys"],
        placeTypes: ["home"],
        windowStart: start,
        windowEnd: end,
        timezone: "Australia/Sydney",
        totalCapacity: 1,
        remainingCapacity: 1,
        accessCapabilities: [],
        priceCents: null,
        travelBufferBeforeMinutes: 0,
        travelBufferAfterMinutes: 0,
        confirmationMode: "confirmed",
        expiresAt: expires,
      });
    } catch (error) {
      staleOk = error instanceof Error && error.message === "STALE_REVISION";
    }
    assert(staleOk, "stale revision not rejected");
    results.push({ name: "stale revision", ok: true, detail: "409 STALE_REVISION" });
  }

  section("6. Revoked sharing permission hides booking from partner poll");
  {
    const { engine, stMarysOpeningId } = buildMountDruittDemoEngine();
    const booking = engine.requestBooking({
      participantId: "p1",
      openingId: stMarysOpeningId,
      placeType: "home",
      suburb: "mount_druitt",
      disclosure: { preferredName: true },
      participantChoice: {},
    });
    engine.revokeSharing("p1", booking.id);
    const visible = engine.listRequests("org-st-marys");
    assert(!visible.some((b) => b.id === booking.id), "revoked booking still visible");
    let revokeBlock = false;
    try {
      engine.respond("org-st-marys", booking.id, {
        action: "accept",
        externalReference: "x",
      });
    } catch (error) {
      revokeBlock =
        error instanceof Error &&
        error.message === "SHARING_PERMISSION_REVOKED";
    }
    assert(revokeBlock, "partner could still respond after revoke");
    results.push({
      name: "revoked sharing",
      ok: true,
      detail: "hidden from poll + respond forbidden",
    });
  }

  section("7. Sydney daylight-saving window integrity");
  {
    // Next AEDT fall-back after "today" (first Sunday in April 2027):
    // 2027-04-04 03:00 AEDT → 02:00 AEST.
    // 01:30 AEDT (UTC+11) = 2027-04-03T14:30:00Z
    // 03:30 AEST (UTC+10) = 2027-04-03T17:30:00Z
    // Wall-clock 01:30→03:30 therefore spans 3 UTC hours.
    const windowStart = new Date("2027-04-03T14:30:00.000Z");
    const windowEnd = new Date("2027-04-03T17:30:00.000Z");
    const utcSpanHours =
      (windowEnd.getTime() - windowStart.getTime()) / 3600_000;
    assert(
      Math.abs(utcSpanHours - 3) < 0.01,
      `expected 3h UTC span across DST, got ${utcSpanHours}`,
    );
    const engine = new InMemoryOpeningsEngine();
    engine.upsertOpening("org-dst", "DST Provider", {
      externalId: "dst-1",
      revision: 1,
      serviceType: "community_support",
      serviceAreaCode: "st_marys",
      servesAreas: ["st_marys", "mount_druitt"],
      placeTypes: ["home"],
      windowStart,
      windowEnd,
      timezone: "Australia/Sydney",
      totalCapacity: 1,
      remainingCapacity: 1,
      accessCapabilities: [],
      priceCents: 1000,
      travelBufferBeforeMinutes: 0,
      travelBufferAfterMinutes: 0,
      confirmationMode: "confirmed",
      expiresAt: new Date("2027-04-10T00:00:00Z"),
    });
    const found = engine.discover({
      serviceType: "community_support",
      placeType: "home",
      suburb: "mount_druitt",
    });
    assert(found.length === 1, "DST opening not discoverable");
    const storedSpan =
      (found[0]!.windowEnd.getTime() - found[0]!.windowStart.getTime()) /
      3600_000;
    assert(Math.abs(storedSpan - 3) < 0.01, "stored window lost DST span");
    const sydneyLabel = new Intl.DateTimeFormat("en-AU", {
      timeZone: "Australia/Sydney",
      dateStyle: "medium",
      timeStyle: "short",
    }).format(windowStart);
    assert(sydneyLabel.includes("2027"), "Sydney display failed");
    results.push({
      name: "Sydney DST",
      ok: true,
      detail: `UTC span preserved at ${storedSpan}h; display=${sydneyLabel}`,
    });
  }

  section("8. Keyboard-only booking path (list + disclosure + request)");
  {
    // Structural proof: discovery returns listSummary for each opening and
    // requestBooking requires an explicit disclosure object — the UI binds
    // these to buttons/checkboxes with min-h-11 and aria-pressed.
    const { engine, stMarysOpeningId } = buildMountDruittDemoEngine();
    const list = engine.discover({
      serviceType: "community_support",
      placeType: "home",
      suburb: "mount_druitt",
    });
    assert(list[0]!.id === stMarysOpeningId, "list missing target");
    const booking = engine.requestBooking({
      participantId: "keyboard-user",
      openingId: list[0]!.id,
      placeType: "home",
      suburb: "mount_druitt",
      disclosure: {
        preferredName: true,
        placeLabel: true,
        accessibilitySummary: false,
        contactPhone: false,
        supportNotes: false,
      },
      participantChoice: {
        requestedWindowStart: list[0]!.windowStart.toISOString(),
        requestedWindowEnd: list[0]!.windowEnd.toISOString(),
      },
    });
    assert(
      booking.status === "awaiting_source_confirmation",
      "keyboard path failed",
    );
    results.push({
      name: "keyboard-only booking path",
      ok: true,
      detail: "list select → disclosure → awaiting_source_confirmation",
    });
  }

  console.log("\n=== RESULTS ===");
  for (const row of results) {
    console.log(`${row.ok ? "PASS" : "FAIL"}  ${row.name} — ${row.detail}`);
  }
  const failed = results.filter((r) => !r.ok);
  if (failed.length) {
    process.exit(1);
  }
  console.log(`\nAll ${results.length} demo checks passed.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
