import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  accessVenueProfile: { findUnique: vi.fn(), findFirst: vi.fn() },
  accessVenueClaim: { findMany: vi.fn(), findFirst: vi.fn() },
  accessObservationRecord: { findMany: vi.fn(), findFirst: vi.fn() },
  transportVehicle: { findFirst: vi.fn() },
  transportVehicleAvailability: {
    findMany: vi.fn(),
    create: vi.fn(),
    count: vi.fn(),
  },
  transportTripRequest: { findMany: vi.fn() },
  $transaction: vi.fn(),
}));
const createObservation = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/access/infrastructure/observation-service", () => ({
  AccessGraphError: class AccessGraphError extends Error {
    status = 400;
  },
  createAccessObservation: createObservation,
}));

import {
  DEMAND_MAX_ROWS,
  loadDemandSignal,
} from "@/lib/transport/availability/demand";
import {
  findDeclaredVehicles,
  publishVehicleWindow,
} from "@/lib/transport/availability/vehicles";
import {
  publishVenueParking,
  readVenueParking,
} from "@/lib/transport/availability/venue-parking";

const NOW = new Date("2026-12-19T23:30:00.000Z");

beforeEach(() => {
  for (const model of Object.values(db)) {
    if (typeof model === "function") model.mockReset();
    else for (const fn of Object.values(model)) fn.mockReset();
  }
  createObservation.mockReset();
  db.$transaction.mockImplementation((work: (tx: typeof db) => unknown) =>
    work(db),
  );
});

describe("venue parking trust", () => {
  it("reads only observations made by the venue's current owners", async () => {
    db.accessVenueProfile.findUnique.mockResolvedValue({
      ownerUserId: "owner",
    });
    db.accessVenueClaim.findMany.mockResolvedValue([{ userId: "claimant" }]);
    db.accessObservationRecord.findFirst.mockResolvedValue(null);
    await readVenueParking("place-1", NOW);
    // One newest-row read per feature, each limited to the current owners.
    expect(db.accessObservationRecord.findFirst).toHaveBeenCalledTimes(3);
    for (const [args] of db.accessObservationRecord.findFirst.mock.calls) {
      expect(args.where).toMatchObject({
        placeId: "place-1",
        sourceType: "venue",
      });
      expect([...args.where.observerUserId.in].sort()).toEqual([
        "claimant",
        "owner",
      ]);
    }
  });

  it("trusts nothing when a venue has no owner, however the rows are labelled", async () => {
    db.accessVenueProfile.findUnique.mockResolvedValue(null);
    db.accessVenueClaim.findMany.mockResolvedValue([]);
    const facts = await readVenueParking("place-1", NOW);
    expect(db.accessObservationRecord.findFirst).not.toHaveBeenCalled();
    expect(facts.baysTotal.state).toBe("unknown");
  });

  it("doesn't append a second set of observations for a retried publication", async () => {
    db.accessVenueProfile.findFirst.mockResolvedValue({ id: "profile" });
    db.accessVenueClaim.findFirst.mockResolvedValue(null);
    db.accessVenueProfile.findUnique.mockResolvedValue({
      ownerUserId: "owner",
    });
    db.accessVenueClaim.findMany.mockResolvedValue([]);
    db.accessObservationRecord.findMany.mockResolvedValue([]);
    db.accessObservationRecord.findFirst.mockResolvedValue({
      id: "already-there",
    });
    const enteredAt = new Date(NOW.getTime() - 60_000).toISOString();
    await publishVenueParking(
      "owner",
      { placeId: "place-1", baysTotal: 2, observedAt: enteredAt },
      NOW,
    );
    expect(createObservation).not.toHaveBeenCalled();
    expect(
      db.accessObservationRecord.findFirst.mock.calls[0]![0].where.observedAt,
    ).toEqual(new Date(enteredAt));
  });
});

describe("vehicle windows", () => {
  it("looks for windows covering the hour before arrival, filtering suitability in the database", async () => {
    db.transportVehicleAvailability.count.mockResolvedValue(3);
    db.transportVehicleAvailability.findMany
      .mockResolvedValueOnce([{ vehicleId: "out-of-service" }])
      .mockResolvedValueOnce([]);
    const fact = await findDeclaredVehicles(
      new Date("2026-12-21T01:00:00.000Z"),
      { requiresWheelchairAccessible: true },
    );
    expect(
      db.transportVehicleAvailability.count.mock.calls[0]![0].where,
    ).toEqual({
      startAt: { lt: new Date("2026-12-21T01:00:00.000Z") },
      endAt: { gt: new Date("2026-12-21T00:00:00.000Z") },
    });
    const candidates =
      db.transportVehicleAvailability.findMany.mock.calls[1]![0].where;
    expect(candidates).toMatchObject({
      available: true,
      startAt: { lte: new Date("2026-12-21T00:00:00.000Z") },
      endAt: { gte: new Date("2026-12-21T01:00:00.000Z") },
      vehicleId: { notIn: ["out-of-service"] },
      vehicle: {
        active: true,
        organisation: { status: "active" },
        features: { some: { wheelchairAccessible: true } },
      },
    });
    // Windows exist for this time but none suits: a known "no", not unknown.
    expect(fact).toMatchObject({ state: "declared", value: [] });
  });

  it("treats a retried publish of the same window as success, inside a serializable transaction", async () => {
    db.transportVehicle.findFirst.mockResolvedValue({
      id: "v1",
      active: true,
      displayName: "WAV",
    });
    const startAt = new Date("2026-12-21T00:00:00.000Z");
    const endAt = new Date("2026-12-21T04:00:00.000Z");
    db.transportVehicleAvailability.findMany.mockResolvedValue([
      { id: "w1", startAt, endAt, available: true },
    ]);
    const window = await publishVehicleWindow(
      "org-1",
      {
        vehicleId: "v1",
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
        available: true,
      },
      NOW,
    );
    expect(window).toMatchObject({ id: "w1", replayed: true });
    expect(db.transportVehicleAvailability.create).not.toHaveBeenCalled();
    expect(db.$transaction.mock.calls[0]![1]).toEqual({
      isolationLevel: "Serializable",
    });
  });

  it("still refuses a different overlapping window", async () => {
    db.transportVehicle.findFirst.mockResolvedValue({
      id: "v1",
      active: true,
      displayName: "WAV",
    });
    db.transportVehicleAvailability.findMany.mockResolvedValue([
      {
        id: "w1",
        startAt: new Date("2026-12-21T01:00:00.000Z"),
        endAt: new Date("2026-12-21T03:00:00.000Z"),
        available: true,
      },
    ]);
    await expect(
      publishVehicleWindow(
        "org-1",
        {
          vehicleId: "v1",
          startAt: "2026-12-21T00:00:00.000Z",
          endAt: "2026-12-21T04:00:00.000Z",
          available: true,
        },
        NOW,
      ),
    ).rejects.toMatchObject({ status: 409 });
  });
});

describe("demand paging", () => {
  it("reads every page and says when the safety bound cut it short", async () => {
    const row = (id: number) => ({
      id: String(id).padStart(7, "0"),
      participantId: `p${id % 7}`,
      dropoffSuburb: "Parramatta",
      scheduledStart: new Date("2026-12-14T22:15:00Z"),
      mobilityRequirements: {},
    });
    let served = 0;
    db.transportTripRequest.findMany.mockImplementation(
      ({ take }: { take: number }) => {
        const page = Array.from({ length: take }, () => row(served++));
        return Promise.resolve(page);
      },
    );
    const signal = await loadDemandSignal(NOW);
    expect(served).toBe(DEMAND_MAX_ROWS);
    expect(signal.partial).toBe(true);
    expect(signal.note).toMatch(/minimums/);
    expect(signal.cells[0]).toMatchObject({
      suburb: "Parramatta",
      count: DEMAND_MAX_ROWS,
    });
    // Later pages continue from the last id.
    expect(db.transportTripRequest.findMany.mock.calls[1]![0]).toMatchObject({
      cursor: { id: "0004999" },
      skip: 1,
    });
  });
});
