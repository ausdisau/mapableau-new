import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  AVAILABILITY_STATES,
  AVAILABILITY_WORDS,
  carParkAvailability,
  evidenceFromConfidence,
  venueBayAvailability,
  venueBayReading,
} from "@/lib/transport/availability/availability-states";
import type { CarParkReading } from "@/lib/transport/availability/carparks";
import {
  ageFeature,
  buildTransportMap,
  offsetMetres,
  searchFeatures,
  sortByDistance,
} from "@/lib/transport/availability/map-model";
import {
  MAP_RENDERERS,
  activeMapRenderer,
} from "@/lib/transport/availability/map-renderers";
import type { VenueParkingFacts } from "@/lib/transport/availability/venue-parking";

const db = vi.hoisted(() => ({
  accessPlace: { findMany: vi.fn(), findFirst: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

const { findNearbyAccessPlaces } =
  await import("@/lib/transport/availability/nearby-access");

const centre = { latitude: -33.815, longitude: 151.0 };
const now = new Date("2026-12-20T03:00:00.000Z");
const arriveAt = new Date("2026-12-20T04:00:00.000Z");
const minutes = (n: number) =>
  new Date(now.getTime() + n * 60_000).toISOString();

function reading(
  status: CarParkReading["status"],
  state: "confirmed" | "stale" | "unknown" = "confirmed",
  id = "31",
): CarParkReading {
  return {
    facilityId: id,
    name: `Car park ${id}`,
    suburb: "Parramatta",
    distanceMetres: 650,
    status,
    totalGeneralSpaces: 100,
    generalSpacesFree: {
      source: "tfnsw_carpark",
      value: status === "full" ? 0 : 20,
      state,
      observedAt: minutes(-2),
      note: "Estimated.",
    },
    accessibleBays: {
      source: "tfnsw_carpark",
      value: null,
      state: "unknown",
      observedAt: null,
      note: "Not counted.",
    },
  };
}

function venue(
  total: number | null,
  free: number | null,
  freeAt: string | null,
  freeState: "declared" | "stale" | "conflict" = "declared",
  dropOff: boolean | null = null,
): VenueParkingFacts {
  return {
    baysTotal: {
      source: "venue_declared",
      value: total,
      state: total === null ? "unknown" : "declared",
      observedAt: total === null ? null : minutes(-3000),
      note: "",
    },
    baysFreeNow: {
      source: "venue_declared",
      value: free,
      state: free === null ? "unknown" : freeState,
      observedAt: freeAt,
      note: "",
    },
    dropOff: {
      source: "venue_declared",
      value: dropOff,
      state: dropOff === null ? "unknown" : "declared",
      observedAt: dropOff === null ? null : minutes(-3000),
      note: "",
    },
    note: null,
  };
}

describe("availability states", () => {
  it("has the eight states, each with words", () => {
    expect(AVAILABILITY_STATES).toHaveLength(8);
    for (const state of AVAILABILITY_STATES) {
      expect(AVAILABILITY_WORDS[state].length).toBeGreaterThan(0);
    }
  });

  it("reads a car park from its status, and says stale before anything else", () => {
    expect(carParkAvailability(reading("free"))).toBe("available");
    expect(carParkAvailability(reading("almost_full"))).toBe("limited");
    expect(carParkAvailability(reading("full"))).toBe("occupied");
    expect(carParkAvailability(reading("unknown", "unknown"))).toBe("unknown");
    expect(carParkAvailability(reading("unknown", "stale"))).toBe("stale");
  });

  it("says available or occupied at a venue only from a free-bay update near the arrival time", () => {
    expect(venueBayAvailability(venue(4, 2, minutes(-10)), arriveAt)).toBe(
      "available",
    );
    expect(venueBayAvailability(venue(4, 0, minutes(-10)), arriveAt)).toBe(
      "occupied",
    );
    // Five hours before arrival: too far from the arrival time to say.
    expect(venueBayAvailability(venue(4, 2, minutes(-240)), arriveAt)).toBe(
      "unknown",
    );
    expect(venueBayAvailability(venue(4, null, null), arriveAt)).toBe(
      "unknown",
    );
    expect(
      venueBayAvailability(venue(4, 1, minutes(-10), "conflict"), arriveAt),
    ).toBe("awaiting_verification");
    // A stale or far-off free-bay update isn't used, as in the ledger row:
    // the answer falls back to the bay count.
    expect(
      venueBayAvailability(venue(4, 1, minutes(-200), "stale"), arriveAt),
    ).toBe("unknown");
    expect(
      venueBayReading(venue(4, 1, minutes(-240), "conflict"), arriveAt),
    ).toEqual({
      state: "unknown",
      decidedBy: "bay_count",
      evidence: "declared",
    });
    expect(
      venueBayReading(venue(4, 1, minutes(-10), "conflict"), arriveAt),
    ).toEqual({
      state: "awaiting_verification",
      decidedBy: "free_now",
      evidence: "conflict",
    });
    expect(venueBayAvailability(null, arriveAt)).toBe("unknown");
    // No accessible bays: nothing to be available, or occupied.
    expect(venueBayAvailability(venue(0, null, null), arriveAt)).toBeNull();
    expect(
      venueBayAvailability(venue(0, 0, minutes(-10)), arriveAt),
    ).toBeNull();
    // But a dispute near arrival, or a free count against "none", is shown as such.
    expect(
      venueBayReading(venue(0, 1, minutes(-10), "conflict"), arriveAt).state,
    ).toBe("awaiting_verification");
    expect(venueBayReading(venue(0, 2, minutes(-10)), arriveAt)).toEqual({
      state: "awaiting_verification",
      decidedBy: "free_now",
      evidence: "conflict",
    });
  });

  it("counts only MapAble's own checks as confirmed", () => {
    expect(evidenceFromConfidence("mapable_verified")).toBe("confirmed");
    expect(evidenceFromConfidence("mapable_accredited")).toBe("confirmed");
    expect(evidenceFromConfidence("venue_claimed")).toBe("declared");
    expect(evidenceFromConfidence("user_reported")).toBe("declared");
    expect(evidenceFromConfidence("unknown")).toBe("unknown");
    expect(evidenceFromConfidence("anything else")).toBe("unknown");
  });
});

describe("map model", () => {
  it("places points in metres from the destination, north up, rounded to 10 m", () => {
    expect(
      offsetMetres(centre, { latitude: -33.814, longitude: 151.0 }),
    ).toEqual({ east: 0, north: 110 });
    const east = offsetMetres(centre, {
      latitude: -33.815,
      longitude: 151.001,
    });
    expect(east.north).toBe(0);
    expect(east.east).toBe(90);
    expect(east.east % 10).toBe(0);
  });

  const place = (
    id: string,
    features: string[],
    category = "shop",
    confidence = "venue_claimed",
  ) => ({
    id,
    name: `Place ${id}`,
    category,
    point: { latitude: -33.8141, longitude: 151.0004 },
    distanceMetres: 110,
    features: features as never,
    confidence,
  });

  function build(
    overrides: Partial<Parameters<typeof buildTransportMap>[0]> = {},
  ) {
    return buildTransportMap({
      destination: {
        kind: "place",
        id: "dest",
        name: "Sample Theatre",
        suburb: "Parramatta",
        point: centre,
      },
      arriveAt,
      venue: venue(3, 2, minutes(-5), "declared", true),
      carParks: {
        enabled: true,
        failed: false,
        incomplete: false,
        located: [
          {
            reading: reading("almost_full"),
            point: { latitude: -33.8195, longitude: 151.0045 },
          },
        ],
      },
      access: {
        places: [
          place("a", ["accessible_parking", "step_free_entry"]),
          place("b", [], "public_toilet"),
          place("c", ["changing_places"], "library", "mapable_verified"),
          place("d", ["accessible_dropoff"]),
        ],
        incomplete: false,
      },
      ...overrides,
    });
  }

  it("builds the destination, venue, car park and nearby place layers", () => {
    const model = build();
    const byId = new Map(model.features.map((f) => [f.id, f]));
    expect(byId.get("destination-dest")).toMatchObject({ east: 0, north: 0 });
    expect(byId.get("venue-bays-dest")).toMatchObject({
      layer: "accessible_parking",
      availability: "available",
      evidence: "declared",
    });
    expect(byId.get("venue-dropoff-dest")).toMatchObject({ layer: "drop_off" });
    expect(byId.get("carpark-31")).toMatchObject({
      layer: "car_parks",
      availability: "limited",
      source: "TfNSW Car Park API",
    });
    expect(byId.get("carpark-31")!.detail).toMatch(
      /accessible bays aren't counted/,
    );
    expect(byId.get("access-parking-a")).toMatchObject({
      availability: "unknown",
      evidence: "declared",
    });
    expect(byId.get("access-stepfree-a")).toMatchObject({ layer: "step_free" });
    expect(byId.get("access-dropoff-d")).toMatchObject({ layer: "drop_off" });
    expect(byId.get("access-toilet-c")).toMatchObject({
      layer: "toilets",
      evidence: "confirmed",
    });
    expect(byId.get("access-toilet-c")!.detail).toMatch(/Changing Places/);
  });

  it("never calls listed parking available, and a plain public toilet isn't evidence of an accessible one", () => {
    const model = build();
    for (const feature of model.features) {
      if (feature.id.startsWith("access-parking")) {
        expect(feature.availability).toBe("unknown");
      }
    }
    const toilet = model.features.find((f) => f.id === "access-toilet-b")!;
    expect(toilet.evidence).toBe("unknown");
    expect(toilet.detail).toMatch(/Accessibility not listed/);
  });

  it("sends no coordinates, only metres from the destination", () => {
    const model = build();
    for (const feature of model.features) {
      expect(Object.keys(feature)).not.toContain("latitude");
      expect(Object.keys(feature)).not.toContain("longitude");
      expect(Object.keys(feature)).not.toContain("point");
    }
    expect(JSON.stringify(model)).not.toMatch(/151\.0|-33\.8/);
  });

  it("doesn't draw the destination car park twice", () => {
    const model = build({
      destination: {
        kind: "car_park",
        id: "31",
        name: "Car park 31",
        suburb: null,
        point: centre,
      },
      venue: null,
    });
    expect(model.features.filter((f) => f.id === "carpark-31")).toHaveLength(0);
    expect(
      model.features.filter((f) => f.layer === "destination"),
    ).toHaveLength(1);
  });

  it("says what isn't on the map, and why, so absence isn't read as none", () => {
    const off = build({
      carParks: {
        enabled: false,
        failed: false,
        incomplete: false,
        located: [],
      },
      access: null,
    });
    const reasons = off.notShown.map((item) => `${item.label}: ${item.reason}`);
    expect(reasons.join("\n")).toMatch(/switched off/);
    expect(reasons.join("\n")).toMatch(/place data couldn't be read/);
    expect(reasons.join("\n")).toMatch(/Wheelchair-accessible vehicles/);
    expect(reasons.join("\n")).toMatch(/some list a home address/);
    expect(reasons.join("\n")).toMatch(/lift outages/);

    const failed = build({
      carParks: { enabled: true, failed: true, incomplete: false, located: [] },
      access: { places: [], incomplete: "farther" },
    });
    const failedReasons = failed.notShown.map((item) => item.reason).join("\n");
    expect(failedReasons).toMatch(/TfNSW couldn't be read/);
    expect(failedReasons).toMatch(/some further away may be missing/);
    // The row bound reads by id, not distance: a nearer place may be the one missing.
    const unordered = build({
      access: { places: [], incomplete: "unordered" },
    });
    const unorderedReasons = unordered.notShown.map((i) => i.reason).join("\n");
    expect(unorderedReasons).toMatch(
      /more places nearby .* some may be missing/,
    );
    expect(unorderedReasons).not.toMatch(/further away/);
  });

  it("starts on the walkable area, between 500 m and 1.6 km each way", () => {
    expect(
      build({ access: { places: [], incomplete: false } }).extentMetres,
    ).toBe(Math.ceil(650 * 1.15));
    const far = build({
      carParks: {
        enabled: true,
        failed: false,
        incomplete: false,
        located: [
          {
            reading: { ...reading("free"), distanceMetres: 2700 },
            point: { latitude: -33.815, longitude: 151.03 },
          },
        ],
      },
    });
    // The 2.7 km car park is a zoom away; the first view fits the near places.
    expect(far.extentMetres).toBe(500);
    const near = build({
      carParks: {
        enabled: true,
        failed: false,
        incomplete: false,
        located: [],
      },
      access: { places: [], incomplete: false },
    });
    expect(near.extentMetres).toBe(500);
  });

  it("includes the destination's own listed amenities, without repeating what the venue published", () => {
    const model = build({
      access: {
        places: [
          {
            ...place("dest", [
              "accessible_parking",
              "accessible_dropoff",
              "accessible_toilet",
              "step_free_entry",
            ]),
            distanceMetres: 0,
            point: centre,
          },
        ],
        incomplete: false,
      },
    });
    const ids = model.features.map((f) => f.id);
    // The venue's own bays and drop-off stand; the listings for them don't repeat.
    expect(ids).toContain("venue-bays-dest");
    expect(ids).toContain("venue-dropoff-dest");
    expect(ids).not.toContain("access-parking-dest");
    expect(ids).not.toContain("access-dropoff-dest");
    const toilet = model.features.find((f) => f.id === "access-toilet-dest")!;
    expect(toilet).toMatchObject({ east: 0, north: 0, distanceMetres: 0 });
    expect(toilet.detail).toMatch(/^At the venue: Accessible toilet listed/);
    expect(ids).toContain("access-stepfree-dest");
  });

  it('lets the venue\'s own "none" win over a listing for the same place', () => {
    const listed = {
      ...place("dest", ["accessible_parking", "accessible_dropoff"]),
      distanceMetres: 0,
      point: centre,
    };
    const noBays = {
      ...venue(0, null, null),
      dropOff: {
        ...venue(0, null, null).dropOff,
        value: false,
        state: "declared" as const,
      },
    };
    const model = build({
      venue: noBays,
      access: { places: [listed], incomplete: false },
    });
    const ids = model.features.map((f) => f.id);
    expect(ids).not.toContain("venue-bays-dest");
    expect(ids).not.toContain("access-parking-dest");
    expect(ids).not.toContain("access-dropoff-dest");
  });

  it("keeps a listing when the venue's update didn't answer, or is disputed", () => {
    const listed = {
      ...place("dest", ["accessible_parking", "accessible_dropoff"]),
      distanceMetres: 0,
      point: centre,
    };
    // A free-bay update far from the arrival time, and no bay count.
    const unused = venue(null, 2, minutes(-300));
    const disputedDropOff = {
      ...unused,
      dropOff: { ...unused.dropOff, value: false, state: "conflict" as const },
    };
    const model = build({
      venue: disputedDropOff,
      access: { places: [listed], incomplete: false },
    });
    const ids = model.features.map((f) => f.id);
    expect(ids).not.toContain("venue-bays-dest");
    expect(ids).toContain("access-parking-dest");
    expect(ids).toContain("access-dropoff-dest");
    const venueDropOff = model.features.find(
      (f) => f.id === "venue-dropoff-dest",
    )!;
    expect(venueDropOff).toMatchObject({ evidence: "conflict" });
    expect(venueDropOff.detail).toMatch(/disagree/);
  });

  it("shows the venue bays with the evidence of the fact that answered", () => {
    const model = build({ venue: venue(3, 1, minutes(-300), "stale") });
    const bays = model.features.find((f) => f.id === "venue-bays-dest")!;
    expect(bays).toMatchObject({
      availability: "unknown",
      evidence: "declared",
    });
    expect(bays.detail).toMatch(/has 3 accessible bays, but not whether/);
  });

  it("gives a car park destination its own live reading", () => {
    const model = build({
      destination: {
        kind: "car_park",
        id: "31",
        name: "Car park 31",
        suburb: null,
        point: centre,
      },
      venue: null,
    });
    const destination = model.features.find((f) => f.layer === "destination")!;
    expect(destination).toMatchObject({
      availability: "limited",
      evidence: "confirmed",
      source: "TfNSW Car Park API",
      liveForMs: 15 * 60_000,
    });
    expect(destination.detail).toMatch(/general spaces free/);
  });

  it("ages a live reading on screen, like the car park board, and leaves other facts alone", () => {
    const model = build();
    const park = model.features.find((f) => f.id === "carpark-31")!;
    const observed = Date.parse(park.observedAt!);
    expect(ageFeature(park, observed + 10 * 60_000)).toBe(park);
    expect(ageFeature(park, observed + 16 * 60_000)).toMatchObject({
      availability: "stale",
      evidence: "stale",
    });
    const toilet = model.features.find((f) => f.id === "access-toilet-c")!;
    expect(ageFeature(toilet, observed + 86_400_000)).toBe(toilet);
  });

  it("sorts by distance and searches names, details and layer words", () => {
    const model = build();
    const sorted = sortByDistance(model.features);
    for (let i = 1; i < sorted.length; i++) {
      expect(sorted[i]!.distanceMetres).toBeGreaterThanOrEqual(
        sorted[i - 1]!.distanceMetres,
      );
    }
    expect(searchFeatures(model.features, "changing").map((f) => f.id)).toEqual(
      ["access-toilet-c"],
    );
    expect(
      searchFeatures(model.features, "live car parks").map((f) => f.id),
    ).toEqual(["carpark-31"]);
    expect(searchFeatures(model.features, "  ")).toHaveLength(
      model.features.length,
    );
  });
});

describe("map renderers", () => {
  it("draws locally; the street map stays off because it would use a third-party service", () => {
    expect(activeMapRenderer().id).toBe("drawn");
    expect(activeMapRenderer().usesNetwork).toBe(false);
    const street = MAP_RENDERERS.find((r) => r.id === "street_map")!;
    expect(street.enabled).toBe(false);
    expect(street.usesNetwork).toBe(true);
  });
});

describe("nearby accessible places", () => {
  beforeEach(() => {
    db.accessPlace.findMany.mockReset();
    db.accessPlace.findFirst.mockReset();
  });

  const row = (id: string, latitude: number, longitude: number) => ({
    id,
    name: `Place ${id}`,
    category: "shop",
    confidence: "venue_claimed",
    location: { latitude, longitude },
    features: [{ type: "accessible_toilet" }, { type: "hearing_loop" }],
  });

  it("reads only published places in a bounded box, and keeps those within 1.5 km", async () => {
    db.accessPlace.findMany.mockResolvedValue([
      row("near", -33.8155, 151.0005),
      row("far", -33.83, 151.0),
      row("nowhere", 0, 0),
    ]);
    const result = await findNearbyAccessPlaces(centre);
    const [args] = db.accessPlace.findMany.mock.calls[0]!;
    expect(args.where.status).toBe("published");
    // The destination is included, so its own toilets and entrances show.
    expect(args.where.id).toBeUndefined();
    expect(args.take).toBe(201);
    expect(args.where.location.is.latitude.gte).toBeLessThan(centre.latitude);
    expect(result.incomplete).toBe(false);
    expect(result.places.map((p) => p.id)).toEqual(["near"]);
    expect(db.accessPlace.findFirst).not.toHaveBeenCalled();
    expect(result.places[0]!.features).toEqual(["accessible_toilet"]);
  });

  it("says when it returns fewer places than it found", async () => {
    db.accessPlace.findMany.mockResolvedValue(
      Array.from({ length: 31 }, (_, i) => row(`p${i}`, -33.8151, 151.0001)),
    );
    const result = await findNearbyAccessPlaces(centre);
    expect(result.places).toHaveLength(30);
    expect(result.incomplete).toBe("farther");
  });

  it("says when more rows matched than it reads", async () => {
    db.accessPlace.findMany.mockResolvedValue(
      Array.from({ length: 201 }, (_, i) => row(`p${i}`, -33.8151, 151.0001)),
    );
    const result = await findNearbyAccessPlaces(centre);
    expect(result.incomplete).toBe("unordered");
    expect(result.places).toHaveLength(30);
  });

  it("reads the destination itself when the row bound would cut it", async () => {
    db.accessPlace.findMany.mockResolvedValue(
      Array.from({ length: 201 }, (_, i) => row(`p${i}`, -33.8151, 151.0001)),
    );
    db.accessPlace.findFirst.mockResolvedValue(row("zz-dest", -33.815, 151.0));
    const result = await findNearbyAccessPlaces(centre, {
      destinationId: "zz-dest",
    });
    const [args] = db.accessPlace.findFirst.mock.calls[0]!;
    expect(args.where).toEqual({ id: "zz-dest", status: "published" });
    expect(result.places[0]!.id).toBe("zz-dest");
  });

  it("doesn't query for a point that isn't a real location", async () => {
    const result = await findNearbyAccessPlaces({ latitude: 0, longitude: 0 });
    expect(result).toEqual({ places: [], incomplete: false });
    expect(db.accessPlace.findMany).not.toHaveBeenCalled();
  });
});
