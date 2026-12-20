import { describe, expect, it } from "vitest";

import { buildAtAGlance } from "@/lib/transport/availability/at-a-glance";
import { buildOperationsDesk } from "@/lib/transport/availability/operations-desk";
import type { ProviderWorkspace } from "@/lib/transport/availability/provider-workspace";
import type { ParticipantSnapshot } from "@/lib/transport/availability/snapshot";

import { snapshot, workspace } from "../fixtures/transport-availability";

const fixtureNow = new Date("2026-12-20T03:00:00.000Z");
const iso = (minutes: number) =>
  new Date(fixtureNow.getTime() + minutes * 60_000).toISOString();

function venueFacts(
  total: number | null,
  free: number | null,
  freeMinutesAgo: number,
  freeState: "declared" | "stale" | "conflict" = "declared",
): NonNullable<ParticipantSnapshot["venue"]> {
  return {
    baysTotal: {
      source: "venue_declared",
      value: total,
      state: total === null ? "unknown" : "declared",
      observedAt: total === null ? null : iso(-3000),
      note: "",
    },
    baysFreeNow: {
      source: "venue_declared",
      value: free,
      state: free === null ? "unknown" : freeState,
      observedAt: free === null ? null : iso(-freeMinutesAgo),
      note: "",
    },
    dropOff: {
      source: "venue_declared",
      value: true,
      state: "declared",
      observedAt: iso(-3000),
      note: "",
    },
    note: null,
  };
}

const glance = (
  overrides: Partial<ParticipantSnapshot>,
  now = fixtureNow.getTime(),
) =>
  Object.fromEntries(
    buildAtAGlance({ ...snapshot, ...overrides }, now).map((a) => [a.id, a]),
  );

describe("at a glance", () => {
  it("answers the four questions, in order, with the ledger's evidence", () => {
    const answers = buildAtAGlance(snapshot, fixtureNow.getTime());
    expect(answers.map((a) => a.id)).toEqual([
      "venue_bays",
      "car_parks",
      "vehicle",
      "drop_off",
    ]);
    const byId = Object.fromEntries(answers.map((a) => [a.id, a]));
    expect(byId.car_parks).toMatchObject({
      availability: "limited",
      evidence: "confirmed",
      target: "parking",
    });
    expect(byId.car_parks!.answer).toMatch(
      /~14 general spaces free at Sample Station Car Park, 650 m away/,
    );
    expect(byId.car_parks!.answer).toMatch(/accessible bays aren't counted/);
    expect(byId.drop_off).toMatchObject({
      availability: null,
      evidence: "declared",
      answer: "The venue says there is one.",
    });
  });

  it("calls a venue bay available only from a recent free-bay update, and never bookable", () => {
    // Arrival is 75 minutes after the fixture's "now".
    const fresh = glance({ venue: venueFacts(3, 2, 10) });
    expect(fresh.venue_bays).toMatchObject({
      availability: "available",
      evidence: "declared",
    });
    expect(fresh.venue_bays!.answer).toMatch(
      /2 were free at .* can't be booked/,
    );
    const countOnly = glance({ venue: venueFacts(3, null, 0) });
    expect(countOnly.venue_bays).toMatchObject({ availability: "unknown" });
    expect(countOnly.venue_bays!.answer).toMatch(/has 3 accessible bays, but/);
    // A stale or far-off update doesn't answer, as in the ledger row; the bay
    // count does, with its own evidence.
    const old = glance({ venue: venueFacts(3, 1, 300, "stale") }).venue_bays!;
    expect(old).toMatchObject({
      availability: "unknown",
      evidence: "declared",
    });
    expect(old.answer).toMatch(/has 3 accessible bays, but/);
    expect(
      glance({ venue: venueFacts(3, 1, 300, "conflict") }).venue_bays!,
    ).toMatchObject({ availability: "unknown", evidence: "declared" });
    expect(
      glance({ venue: venueFacts(3, 1, 10, "conflict") }).venue_bays!,
    ).toMatchObject({
      availability: "awaiting_verification",
      evidence: "conflict",
    });
    const none = glance({ venue: venueFacts(0, null, 0) }).venue_bays!;
    expect(none.availability).toBeNull();
    expect(none.answer).toBe("The venue says it has no accessible bays.");
  });

  it("is honest when the destination is a car park or the venue couldn't be read", () => {
    const carPark = glance({
      destination: { kind: "car_park", id: "31", name: "x", suburb: null },
    }).venue_bays!;
    expect(carPark).toMatchObject({
      availability: "unknown",
      evidence: "unknown",
    });
    expect(carPark.answer).toMatch(/TfNSW doesn't count its accessible bays/);
    expect(glance({ venue: null }).venue_bays!.answer).toMatch(/couldn't read/);
  });

  it("never says a vehicle is occupied just because no provider declared one", () => {
    const none = glance({ vehicleOffers: [] }).vehicle!;
    expect(none.availability).toBe("unknown");
    expect(none.question).toBe(
      "A wheelchair-accessible vehicle around your time",
    );
    const some = glance({
      vehicleOffers: [
        { organisationName: "A", vehicleCount: 2 },
        { organisationName: "B", vehicleCount: 1 },
      ],
    }).vehicle!;
    expect(some.availability).toBe("available");
    expect(some.answer).toMatch(
      /2 providers say 3 vehicles are free .* Nothing is held/,
    );
  });

  it("ages the car park answer while the page stays open, and never calls an old count now", () => {
    const later = glance({}, fixtureNow.getTime() + 20 * 60_000).car_parks!;
    expect(later).toMatchObject({ availability: "stale", evidence: "stale" });
    expect(later.answer).toMatch(/too old to rely on/);
    expect(later.answer).not.toMatch(/That's now/);
  });

  it("talks about the car park itself when the trip is to a car park", () => {
    const card = glance({
      destination: {
        kind: "car_park",
        id: "31",
        name: "Sample Station Car Park",
        suburb: null,
      },
    }).car_parks!;
    expect(card.question).toBe("General spaces at this car park");
    expect(card.answer).toMatch(
      /^~14 general spaces free at Sample Station Car Park\./,
    );
    expect(card.answer).not.toMatch(/away/);
    const missing = glance({
      destination: { kind: "car_park", id: "99", name: "Unread", suburb: null },
    }).car_parks!;
    expect(missing).toMatchObject({
      availability: "unknown",
      evidence: "unknown",
    });
    expect(missing.answer).toBe("TfNSW sent no reading for this car park.");
  });

  it("says a closer car park may be missing when some couldn't be read", () => {
    const card = glance({
      carParks: { ...snapshot.carParks, incomplete: true },
    }).car_parks!;
    expect(card.availability).toBe("limited");
    expect(card.answer).toMatch(/a closer one may be missing/);
  });

  it("says a vehicle lookup that couldn't be read is unknown, not none", () => {
    const rows = snapshot.rows.map((row) =>
      row.id === "vehicles"
        ? {
            ...row,
            known: false,
            met: "unknown" as const,
            evidence: "unknown" as const,
            explanation: "MapAble couldn't read this just now. Try again.",
          }
        : row,
    );
    const failed = glance({ rows, vehicleOffers: [] }).vehicle!;
    expect(failed).toMatchObject({
      availability: "unknown",
      evidence: "unknown",
    });
    expect(failed.answer).toBe(
      "MapAble couldn't read this just now. Try again.",
    );
    expect(glance({ vehicleOffers: [] }).vehicle!.answer).toMatch(
      /Providers have published times, but none covers yours/,
    );
  });

  it("says why car parks are unknown, and that none nearby is a fact", () => {
    const base = snapshot.carParks;
    expect(
      glance({ carParks: { ...base, enabled: false } }).car_parks!.answer,
    ).toMatch(/isn't switched on/);
    expect(
      glance({ carParks: { ...base, failed: true } }).car_parks!.availability,
    ).toBe("unknown");
    const empty = glance({
      carParks: { ...base, readings: [], incomplete: false },
    }).car_parks!;
    expect(empty).toMatchObject({ availability: null, evidence: "confirmed" });
    expect(
      glance({ carParks: { ...base, readings: [], incomplete: true } })
        .car_parks!.availability,
    ).toBe("unknown");
  });

  it("doesn't blame a venue for a car park, and says when reports disagree", () => {
    const carPark = glance({
      destination: { kind: "car_park", id: "31", name: "x", suburb: null },
    }).drop_off!;
    expect(carPark.answer).toBe(
      "This is a car park. MapAble has no drop-off information for it. A listed drop-off or pick-up point is 80 m away.",
    );
    const rows = snapshot.rows.map((row) =>
      row.id === "drop-off"
        ? { ...row, met: "unknown" as const, evidence: "conflict" as const }
        : row,
    );
    const disputed = glance({ rows }).drop_off!;
    expect(disputed.evidence).toBe("conflict");
    expect(disputed.answer).toMatch(/disagree/);
  });

  it("mentions a drop-off listed at the venue when the venue hasn't said", () => {
    const rows = snapshot.rows.map((row) =>
      row.id === "drop-off"
        ? { ...row, met: "unknown" as const, evidence: "unknown" as const }
        : row,
    );
    const listedHere = {
      ...snapshot.map.features.find((f) => f.id === "access-dropoff-place-9")!,
      id: "access-dropoff-place-1",
      east: 0,
      north: 0,
      distanceMetres: 0,
    };
    const map = {
      ...snapshot.map,
      features: [
        ...snapshot.map.features.filter(
          (f) => f.id !== "venue-dropoff-place-1",
        ),
        listedHere,
      ],
    };
    expect(glance({ rows, map }).drop_off!.answer).toBe(
      "The venue hasn't said. A drop-off or pick-up point is listed at the venue, but the venue hasn't confirmed it.",
    );
  });

  it("points to a listed drop-off point nearby when the venue has none", () => {
    const rows = snapshot.rows.map((row) =>
      row.id === "drop-off" ? { ...row, met: "no" as const } : row,
    );
    expect(glance({ rows }).drop_off!.answer).toBe(
      "The venue says there isn't one. A listed drop-off or pick-up point is 80 m away.",
    );
  });
});

describe("operations desk", () => {
  it("counts what the provider published over the next 7 days", () => {
    const { summary } = buildOperationsDesk(workspace, fixtureNow);
    expect(summary).toEqual({
      activeVehicles: 2,
      wheelchairVehicles: 1,
      freeWindowsAhead: 1,
      outOfServiceAhead: 1,
      venues: 1,
      demandGroups: 3,
      hiddenDemandGroups: 11,
    });
  });

  it("flags a vehicle with no free time ahead and an old free-bay update", () => {
    const { alerts } = buildOperationsDesk(workspace, fixtureNow);
    expect(alerts.map((a) => a.id)).toEqual([
      "no-window-v2",
      "stale-free-place-1",
    ]);
    expect(alerts[0]!.section).toBe("vehicles");
    expect(alerts[1]!.detail).toMatch(/older than 2 hours/);
  });

  it("flags a wheelchair vehicle with no boarding equipment, a dispute and missing bays", () => {
    const operator = workspace.operator!;
    const changed = {
      ...workspace,
      operator: {
        ...operator,
        vehicles: [
          {
            ...operator.vehicles[0]!,
            features: {
              wheelchairAccessible: true,
              ramp: false,
              lift: false,
              hoist: false,
            },
          },
          { ...operator.vehicles[1]!, active: false },
        ],
        standingRows: operator.standingRows.map((row) =>
          row.id === "provider-finder" ? { ...row, met: "no" as const } : row,
        ),
      },
      venues: [
        {
          ...workspace.venues[0]!,
          facts: venueFacts(2, 1, 5, "conflict"),
        },
        {
          id: "place-2",
          name: "Second venue",
          suburb: null,
          facts: venueFacts(null, null, 0),
        },
      ],
    } as ProviderWorkspace;
    const ids = buildOperationsDesk(changed, fixtureNow).alerts.map(
      (a) => a.id,
    );
    expect(ids).toEqual([
      "no-boarding-v1",
      "conflict-place-1",
      "no-bays-place-2",
      "provider-finder",
    ]);
  });

  it("works for a venue owner with no transport organisation", () => {
    const { summary, alerts } = buildOperationsDesk(
      { ...workspace, operator: null },
      fixtureNow,
    );
    expect(summary.activeVehicles).toBe(0);
    expect(summary.venues).toBe(1);
    expect(alerts.every((a) => a.section === "venues")).toBe(true);
  });
});
