import { describe, expect, it } from "vitest";

import {
  aggregateDemand,
  timeBandForHour,
} from "@/lib/transport/availability/demand";
import {
  buildParticipantLedger,
  summariseLedger,
  type LedgerInputs,
} from "@/lib/transport/availability/ledger";
import { sydneyWallClockToIso } from "@/lib/transport/availability/sydney-clock";
import {
  groupDeclaredVehicles,
  validateWindow,
  vehicleMeetsNeeds,
} from "@/lib/transport/availability/vehicles";
import {
  foldVenueParking,
  publicationTime,
  validateVenueParkingInput,
} from "@/lib/transport/availability/venue-parking";

const NOW = new Date("2026-12-19T23:30:00.000Z"); // 10:30 am AEDT, Sunday 20 December

describe("Sydney wall clock", () => {
  it("handles daylight saving and standard time", () => {
    expect(sydneyWallClockToIso("2026-12-20T10:00")).toBe(
      "2026-12-19T23:00:00.000Z",
    );
    expect(sydneyWallClockToIso("2026-07-01 10:00:30")).toBe(
      "2026-07-01T00:00:30.000Z",
    );
    expect(sydneyWallClockToIso("2026-12-20T10:00:00Z")).toBe(
      "2026-12-20T10:00:00.000Z",
    );
    expect(sydneyWallClockToIso("20/12/2026")).toBeNull();
  });
});

describe("venue parking", () => {
  const row = (
    featureKey: string,
    value: unknown,
    minutesAgo: number,
    disputed = false,
  ) => ({
    featureKey,
    valueJson: value,
    observedAt: new Date(NOW.getTime() - minutesAgo * 60_000),
    disputed,
  });

  it("keeps the newest observation per feature as 'said, not checked'", () => {
    const facts = foldVenueParking(
      [
        row("accessible_parking.bays_total", 2, 60 * 24 * 30),
        row("accessible_parking.bays_total", 3, 60 * 24),
        row("accessible_parking.bays_free_now", 1, 20),
        row("accessible_dropoff.available", true, 60),
      ],
      NOW,
    );
    expect(facts.baysTotal).toMatchObject({ value: 3, state: "declared" });
    expect(facts.baysFreeNow).toMatchObject({ value: 1, state: "declared" });
    expect(facts.dropOff).toMatchObject({ value: true, state: "declared" });
  });

  it("goes stale after two hours for 'free now', and conflict when disputed", () => {
    const facts = foldVenueParking(
      [
        row("accessible_parking.bays_free_now", 2, 150),
        row("accessible_parking.bays_total", 4, 200, true),
      ],
      NOW,
    );
    expect(facts.baysFreeNow.state).toBe("stale");
    expect(facts.baysTotal.state).toBe("conflict");
  });

  it("treats junk values as unknown", () => {
    const facts = foldVenueParking(
      [row("accessible_parking.bays_total", "lots", 5)],
      NOW,
    );
    expect(facts.baysTotal).toMatchObject({ value: null, state: "unknown" });
    expect(facts.dropOff.state).toBe("unknown");
  });

  it("validates what a venue publishes", () => {
    expect(
      validateVenueParkingInput({
        placeId: "p1",
        baysTotal: 2,
        baysFreeNow: 3,
      }),
    ).toMatch(/can't be more/);
    expect(validateVenueParkingInput({ placeId: "p1", baysTotal: -1 })).toMatch(
      /whole number/,
    );
    expect(
      validateVenueParkingInput({
        placeId: "p1",
        baysTotal: 2,
        baysFreeNow: 1,
        dropOffAvailable: true,
      }),
    ).toBeNull();
  });
});

describe("vehicle windows", () => {
  const vehicle = (
    overrides: Partial<{
      active: boolean;
      status: string;
      wav: boolean;
      org: string;
    }> = {},
  ) => ({
    active: overrides.active ?? true,
    organisationId: overrides.org ?? "org-a",
    organisation: {
      name: overrides.org === "org-b" ? "Bay Transport" : "Access Rides",
      status: overrides.status ?? "active",
    },
    features: [
      {
        wheelchairAccessible: overrides.wav ?? true,
        rampAvailable: true,
        liftAvailable: false,
        hoistAvailable: false,
      },
    ],
  });
  const tripStart = new Date("2026-12-21T00:00:00.000Z");
  const tripEnd = new Date("2026-12-21T01:00:00.000Z");
  const window = (
    vehicleId: string,
    start: string,
    end: string,
    available: boolean,
    v = vehicle(),
  ) => ({
    vehicleId,
    available,
    startAt: new Date(start),
    endAt: new Date(end),
    vehicle: v,
  });

  it("validates windows", () => {
    const base = { vehicleId: "v1", available: true };
    expect(
      validateWindow(
        {
          ...base,
          startAt: "2026-12-21T02:00:00Z",
          endAt: "2026-12-21T01:00:00Z",
        },
        NOW,
      ),
    ).toMatch(/after/);
    expect(
      validateWindow(
        {
          ...base,
          startAt: "2026-12-21T00:00:00Z",
          endAt: "2026-12-22T01:00:00Z",
        },
        NOW,
      ),
    ).toMatch(/24 hours/);
    expect(
      validateWindow(
        {
          ...base,
          startAt: "2026-12-18T00:00:00Z",
          endAt: "2026-12-18T01:00:00Z",
        },
        NOW,
      ),
    ).toMatch(/ended/);
    expect(
      validateWindow(
        {
          ...base,
          startAt: "2027-03-01T00:00:00Z",
          endAt: "2027-03-01T01:00:00Z",
        },
        NOW,
      ),
    ).toMatch(/60 days/);
    expect(
      validateWindow(
        {
          ...base,
          startAt: "2026-12-21T00:00:00Z",
          endAt: "2026-12-21T08:00:00Z",
        },
        NOW,
      ),
    ).toBeNull();
  });

  it("checks equipment needs, and lets unstated needs pass", () => {
    const features = {
      wheelchairAccessible: true,
      ramp: false,
      lift: true,
      hoist: false,
    };
    expect(
      vehicleMeetsNeeds(features, {
        requiresWheelchairAccessible: true,
        requiresLift: true,
      }),
    ).toBe(true);
    expect(vehicleMeetsNeeds(features, { requiresRamp: true })).toBe(false);
    expect(vehicleMeetsNeeds(features, {})).toBe(true);
  });

  it("counts vehicles whose free window covers the whole trip, grouped by provider", () => {
    const offers = groupDeclaredVehicles(
      [
        window("v1", "2026-12-20T22:00:00Z", "2026-12-21T04:00:00Z", true),
        window("v2", "2026-12-20T22:00:00Z", "2026-12-21T04:00:00Z", true),
        // Out of service during the trip: blocks v2.
        window("v2", "2026-12-21T00:30:00Z", "2026-12-21T02:00:00Z", false),
        // Ends before the trip ends: doesn't count.
        window("v3", "2026-12-20T22:00:00Z", "2026-12-21T00:30:00Z", true),
        // Not wheelchair accessible.
        window(
          "v4",
          "2026-12-20T22:00:00Z",
          "2026-12-21T04:00:00Z",
          true,
          vehicle({ wav: false }),
        ),
        // Inactive organisation.
        window(
          "v5",
          "2026-12-20T22:00:00Z",
          "2026-12-21T04:00:00Z",
          true,
          vehicle({ status: "suspended" }),
        ),
        window(
          "v6",
          "2026-12-20T22:00:00Z",
          "2026-12-21T04:00:00Z",
          true,
          vehicle({ org: "org-b" }),
        ),
      ],
      tripStart,
      tripEnd,
      { requiresWheelchairAccessible: true },
    );
    expect(offers).toEqual([
      {
        organisationId: "org-a",
        organisationName: "Access Rides",
        vehicleCount: 1,
      },
      {
        organisationId: "org-b",
        organisationName: "Bay Transport",
        vehicleCount: 1,
      },
    ]);
  });
});

describe("demand", () => {
  const request = (
    suburb: string | null,
    iso: string,
    wheelchair: boolean,
    participantId = `p-${Math.random()}`,
  ) => ({
    participantId,
    dropoffSuburb: suburb,
    scheduledStart: new Date(iso),
    mobilityRequirements: wheelchair
      ? { requiresWheelchairAccessible: true }
      : {},
  });

  it("bands times in Sydney", () => {
    expect(timeBandForHour(4)).toBe("night");
    expect(timeBandForHour(9)).toBe("morning");
    expect(timeBandForHour(18)).toBe("evening");
  });

  it("shows only groups of k or more, and names nothing about smaller groups", () => {
    const rows = [
      // Five wheelchair trips to Parramatta at 9–10 am Sydney time (22:00–23:00 UTC the day before).
      ...Array.from({ length: 5 }, (_, i) =>
        request(
          i % 2 ? "parramatta" : " PARRAMATTA ",
          "2026-12-14T22:15:00Z",
          true,
        ),
      ),
      // Two trips to a small suburb: must not appear at all.
      request("Mount Druitt", "2026-12-14T22:15:00Z", true),
      request("Mount Druitt", "2026-12-14T22:45:00Z", true),
      request(null, "2026-12-14T22:15:00Z", false),
    ];
    const result = aggregateDemand(rows, 5);
    expect(result.cells).toEqual([
      {
        suburb: "Parramatta",
        timeBand: "morning",
        need: "wheelchair_vehicle",
        count: 5,
        suppressed: false,
      },
    ]);
    expect(result.suppressedCells).toBe(1);
    expect(JSON.stringify(result)).not.toContain("Mount Druitt");
    expect(JSON.stringify(result)).not.toContain("p-");
  });

  it("counts people, not requests: five requests from one person stay hidden", () => {
    const rows = Array.from({ length: 6 }, () =>
      request("Penrith", "2026-12-14T22:15:00Z", true, "same-person"),
    );
    const result = aggregateDemand(rows, 5);
    expect(result.cells).toEqual([]);
    expect(result.suppressedCells).toBe(1);
  });
});

describe("review fixes", () => {
  const at = (minutesAgo: number) =>
    new Date(NOW.getTime() - minutesAgo * 60_000);

  it("drops an older 'free now' once a newer update leaves it blank", () => {
    const facts = foldVenueParking(
      [
        {
          featureKey: "accessible_parking.bays_free_now",
          valueJson: 3,
          observedAt: at(30),
          disputed: false,
        },
        {
          featureKey: "accessible_parking.bays_total",
          valueJson: 3,
          observedAt: at(30),
          disputed: false,
        },
        {
          featureKey: "accessible_parking.bays_total",
          valueJson: 0,
          observedAt: at(5),
          disputed: false,
        },
      ],
      NOW,
    );
    expect(facts.baysTotal.value).toBe(0);
    expect(facts.baysFreeNow).toMatchObject({ value: null, state: "unknown" });
  });

  it("flags a free count larger than the total as conflicting", () => {
    const facts = foldVenueParking(
      [
        {
          featureKey: "accessible_parking.bays_total",
          valueJson: 2,
          observedAt: at(10),
          disputed: false,
        },
        {
          featureKey: "accessible_parking.bays_free_now",
          valueJson: 4,
          observedAt: at(10),
          disputed: false,
        },
      ],
      NOW,
    );
    expect(facts.baysFreeNow.state).toBe("conflict");
  });

  it("keeps a recent client entry time and ignores implausible ones", () => {
    expect(publicationTime(at(3).toISOString(), NOW).toISOString()).toBe(
      at(3).toISOString(),
    );
    expect(publicationTime(at(60).toISOString(), NOW)).toEqual(NOW);
    expect(
      publicationTime(new Date(NOW.getTime() + 10 * 60_000).toISOString(), NOW),
    ).toEqual(NOW);
    expect(publicationTime("not a date", NOW)).toEqual(NOW);
  });

  it("rejects a time skipped when Sydney clocks go forward", () => {
    expect(sydneyWallClockToIso("2027-10-03T02:30")).toBeNull();
    expect(sydneyWallClockToIso("2027-10-03T03:30")).toBe(
      "2027-10-02T16:30:00.000Z",
    );
  });
});

describe("participant ledger", () => {
  const unknown = <T>(
    source: LedgerInputs["vehicles"]["source"],
    note: string,
  ) => ({
    source,
    value: null as T | null,
    state: "unknown" as const,
    observedAt: null,
    note,
  });

  const base: LedgerInputs = {
    arriveAt: new Date("2026-12-19T23:45:00.000Z"),
    destinationKind: "place",
    venue: foldVenueParking(
      [
        {
          featureKey: "accessible_parking.bays_total",
          valueJson: 2,
          observedAt: new Date("2026-12-01T00:00:00Z"),
          disputed: false,
        },
        {
          featureKey: "accessible_parking.bays_free_now",
          valueJson: 1,
          observedAt: new Date("2026-12-19T23:20:00Z"),
          disputed: false,
        },
      ],
      NOW,
    ),
    carParks: { enabled: false, failed: false, readings: [] },
    vehicles: {
      source: "provider_declared",
      value: [
        {
          organisationId: "o",
          organisationName: "Access Rides",
          vehicleCount: 2,
        },
      ],
      state: "declared",
      observedAt: null,
      note: "Declared by providers.",
    },
    needsWheelchairVehicle: true,
    priceLimits: unknown("ndis_pricing_schedule", "No catalogue."),
    providers: unknown("ndis_provider_finder", "None loaded."),
    budget: {
      source: "ndia_budget",
      value: null,
      state: "unknown",
      observedAt: null,
      consentId: null,
      synthetic: false,
      note: "No stored consent allows MapAble to read this from the NDIA, so it is unknown.",
    },
  };

  it("uses a venue's 'free now' only near the arrival time", () => {
    const rows = buildParticipantLedger(base);
    const bay = rows.find((row) => row.id === "accessible-bay")!;
    expect(bay).toMatchObject({
      known: true,
      met: "yes",
      evidence: "declared",
    });

    const tomorrow = buildParticipantLedger({
      ...base,
      arriveAt: new Date("2026-12-20T23:45:00.000Z"),
    });
    expect(tomorrow.find((row) => row.id === "accessible-bay")).toMatchObject({
      met: "unknown",
      evidence: "declared",
    });
  });

  it("says plainly when live car park data is off and when the budget is unknown", () => {
    const rows = buildParticipantLedger(base);
    expect(rows.find((row) => row.id === "car-parks")).toMatchObject({
      known: false,
      met: "unknown",
      evidence: "unknown",
    });
    expect(
      rows.find((row) => row.id === "transport-budget")!.explanation,
    ).toMatch(/No stored consent/);
    expect(rows.find((row) => row.id === "vehicles")).toMatchObject({
      met: "yes",
      evidence: "declared",
    });
    expect(summariseLedger(rows)).toMatchObject({ total: 7, met: 2 });
  });

  it("never calls a disputed zero total 'not met'", () => {
    const rows = buildParticipantLedger({
      ...base,
      venue: foldVenueParking(
        [
          {
            featureKey: "accessible_parking.bays_total",
            valueJson: 0,
            observedAt: new Date("2026-12-10T00:00:00Z"),
            disputed: true,
          },
        ],
        NOW,
      ),
    });
    expect(rows.find((row) => row.id === "accessible-bay")).toMatchObject({
      met: "unknown",
      evidence: "conflict",
    });
  });

  it("won't say no car park is nearby when some facilities couldn't be read", () => {
    const rows = buildParticipantLedger({
      ...base,
      carParks: {
        enabled: true,
        failed: false,
        incomplete: true,
        readings: [],
      },
    });
    expect(rows.find((row) => row.id === "car-parks")).toMatchObject({
      known: false,
      met: "unknown",
      evidence: "unknown",
    });
  });

  it("drops venue rows for a car park destination", () => {
    const rows = buildParticipantLedger({
      ...base,
      destinationKind: "car_park",
      venue: null,
    });
    expect(rows.map((row) => row.id)).not.toContain("accessible-bay");
    expect(rows.map((row) => row.id)).not.toContain("drop-off");
  });
});
