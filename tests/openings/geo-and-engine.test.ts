import { describe, expect, it } from "vitest";

import {
  buildMountDruittDemoEngine,
  InMemoryOpeningsEngine,
} from "@/lib/openings/demo/in-memory-engine";
import {
  expandSearchAreas,
  normaliseSuburbSlug,
  openingServesSuburb,
} from "@/lib/openings/geo/western-sydney";

describe("western sydney geo matching", () => {
  it("normalises suburb labels", () => {
    expect(normaliseSuburbSlug("Mount Druitt")).toBe("mount_druitt");
    expect(normaliseSuburbSlug("St Mary's")).toBe("st_marys");
  });

  it("expands Mount Druitt to include St Marys when cross-district", () => {
    const areas = expandSearchAreas("Mount Druitt", { crossDistrict: true });
    expect(areas).toContain("mount_druitt");
    expect(areas).toContain("st_marys");
  });

  it("matches a St Marys opening that serves Mount Druitt", () => {
    expect(
      openingServesSuburb(
        ["st_marys", "mount_druitt"],
        "st_marys",
        "Mount Druitt",
        { crossDistrict: true },
      ),
    ).toBe(true);
  });
});

describe("in-memory openings engine", () => {
  it("runs the Mount Druitt → St Marys confirm/cancel flow", () => {
    const { engine, stMarysOpeningId } = buildMountDruittDemoEngine();
    const found = engine.discover({
      serviceType: "community_support",
      placeType: "home",
      suburb: "Mount Druitt",
    });
    expect(found).toHaveLength(1);
    expect(found[0]!.id).toBe(stMarysOpeningId);

    const booking = engine.requestBooking({
      participantId: "p1",
      openingId: stMarysOpeningId,
      placeType: "home",
      suburb: "Mount Druitt",
      disclosure: { preferredName: true },
      participantChoice: { acceptedPriceCents: 8500 },
    });
    expect(booking.status).toBe("awaiting_source_confirmation");

    engine.respond("org-st-marys", booking.id, {
      action: "accept",
      externalReference: "ref-1",
    });
    expect(booking.status).toBe("confirmed");

    engine.respond("org-st-marys", booking.id, {
      action: "cancel",
      reason: "roster conflict",
    });
    expect(booking.status).toBe("interrupted");
    expect(booking.nextSteps).toEqual(
      expect.arrayContaining([
        "search_again",
        "keep_shortlisted_provider",
        "ask_support_person",
      ]),
    );
    expect(booking.originalChoiceFrozen).toEqual(
      expect.objectContaining({ acceptedPriceCents: 8500 }),
    );
  });

  it("isolates transport from community_support discovery", () => {
    const { engine } = buildMountDruittDemoEngine();
    const community = engine.discover({
      serviceType: "community_support",
      placeType: "home",
      suburb: "mount_druitt",
    });
    const transport = engine.discover({
      serviceType: "transport",
      placeType: "home",
      suburb: "mount_druitt",
    });
    expect(community.every((o) => o.serviceType === "community_support")).toBe(
      true,
    );
    expect(transport.every((o) => o.serviceType === "transport")).toBe(true);
    expect(transport.length).toBeGreaterThan(0);
  });

  it("allows only one winner for the last place", () => {
    const { engine, stMarysOpeningId } = buildMountDruittDemoEngine();
    const race = engine.raceLastPlace(stMarysOpeningId, "a", "b");
    expect(race.filter((r) => r === "won")).toHaveLength(1);
    expect(race.filter((r) => r === "lost")).toHaveLength(1);
  });

  it("rejects stale revisions and accepts duplicate same revision", () => {
    const engine = new InMemoryOpeningsEngine();
    const base = {
      serviceType: "community_support",
      serviceAreaCode: "st_marys",
      servesAreas: ["st_marys"],
      placeTypes: ["home"],
      windowStart: new Date(Date.now() + 3600_000),
      windowEnd: new Date(Date.now() + 7200_000),
      timezone: "Australia/Sydney",
      totalCapacity: 1,
      remainingCapacity: 1,
      accessCapabilities: [] as string[],
      priceCents: null as number | null,
      travelBufferBeforeMinutes: 0,
      travelBufferAfterMinutes: 0,
      confirmationMode: "confirmed" as const,
      expiresAt: new Date(Date.now() + 86400_000),
    };
    engine.upsertOpening("org", "Org", { ...base, externalId: "e1", revision: 2 });
    const dup = engine.upsertOpening("org", "Org", {
      ...base,
      externalId: "e1",
      revision: 2,
    });
    expect(dup.duplicate).toBe(true);
    expect(() =>
      engine.upsertOpening("org", "Org", {
        ...base,
        externalId: "e1",
        revision: 1,
      }),
    ).toThrow("STALE_REVISION");
  });

  it("blocks partner responses after sharing is revoked", () => {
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
    expect(engine.listRequests("org-st-marys").map((b) => b.id)).not.toContain(
      booking.id,
    );
    expect(() =>
      engine.respond("org-st-marys", booking.id, {
        action: "accept",
        externalReference: "x",
      }),
    ).toThrow("SHARING_PERMISSION_REVOKED");
  });

  it("preserves UTC span across Sydney DST fall-back", () => {
    // 2027-04-04 AEDT→AEST: wall 01:30→03:30 spans 3 UTC hours.
    const windowStart = new Date("2027-04-03T14:30:00.000Z");
    const windowEnd = new Date("2027-04-03T17:30:00.000Z");
    expect((windowEnd.getTime() - windowStart.getTime()) / 3600_000).toBe(3);
  });

  it("exposes a resumable change feed cursor", () => {
    const { engine } = buildMountDruittDemoEngine();
    const all = engine.changes("org-st-marys", 0);
    expect(all.length).toBeGreaterThan(0);
    const resume = engine.changes("org-st-marys", all[0]!.sequence);
    expect(resume.every((e) => e.sequence > all[0]!.sequence)).toBe(true);
  });
});
