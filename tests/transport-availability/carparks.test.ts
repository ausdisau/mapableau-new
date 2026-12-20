import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  listTfnswCarParks,
  parseTfnswCarPark,
  parseTfnswCarParkList,
  parseTfnswFacilityIndex,
  type TfnswCarPark,
} from "@/lib/tfnsw/carpark-service";
import { clearTfnswClientCache } from "@/lib/tfnsw/client";
import {
  ACCESSIBLE_BAYS_NOT_IN_FEED,
  carParkStatus,
  describeGeneralSpaces,
  nearestCarParks,
  readCarPark,
} from "@/lib/transport/availability/carparks";

/** Shape as TfNSW sends it: numbers as strings, Sydney time with no offset. */
const TALLAWONG = {
  tsn: "2155384",
  time: "1766186581",
  spots: "1004",
  zones: [
    {
      spots: "1004",
      zone_name: "Tallawong P1",
      parent_zone_id: "0",
      occupancy: {
        total: "990",
        loop: null,
        monthlies: null,
        open_gate: null,
        transients: null,
      },
      zone_id: "1",
    },
  ],
  ParkID: "1",
  occupancy: {
    loop: "985",
    total: "990",
    monthlies: null,
    open_gate: null,
    transients: null,
  },
  MessageDate: "2026-12-20T10:23:01",
  facility_id: "1",
  facility_name: "Tallawong Station Car Park",
  tfnsw_facility_id: "2155384TPR001",
  location: {
    suburb: "Rouse Hill",
    address: "Cudgegong Rd",
    latitude: "-33.6914",
    longitude: "150.9049",
  },
};

const NOW = new Date("2026-12-19T23:30:00.000Z"); // 10:30 am AEDT, 20 December

describe("TfNSW car park parsing", () => {
  it("reads string numbers and treats MessageDate as Sydney time", () => {
    const park = parseTfnswCarPark(TALLAWONG)!;
    expect(park.facilityId).toBe("1");
    expect(park.totalSpaces).toBe(1004);
    expect(park.occupiedSpaces).toBe(990);
    expect(park.latitude).toBeCloseTo(-33.6914);
    // 10:23:01 in Sydney (AEDT, UTC+11) is 23:23:01 UTC the day before.
    expect(park.observedAt).toBe("2026-12-19T23:23:01.000Z");
    expect(park.zones[0]).toMatchObject({
      zoneName: "Tallawong P1",
      spots: 1004,
      occupied: 990,
    });
  });

  it("accepts coordinates in the alternative shapes and rejects (0, 0)", () => {
    const viaCoordinates = parseTfnswCarPark({
      ...TALLAWONG,
      location: { suburb: "Rouse Hill" },
      coordinates: { lat: -33.7, lng: 150.9 },
    })!;
    expect(viaCoordinates).toMatchObject({ latitude: -33.7, longitude: 150.9 });

    const nowhere = parseTfnswCarPark({
      ...TALLAWONG,
      location: { latitude: "0", longitude: "0" },
    })!;
    expect(nowhere).toMatchObject({ latitude: null, longitude: null });
  });

  it("returns null for records with no identity", () => {
    expect(parseTfnswCarPark({ spots: "10" })).toBeNull();
    expect(parseTfnswCarPark("Tallawong")).toBeNull();
  });

  it("parses arrays, wrapped lists and id-keyed objects, without duplicates", () => {
    const second = {
      ...TALLAWONG,
      facility_id: "2",
      facility_name: "Kellyville Station Car Park",
    };
    expect(parseTfnswCarParkList([TALLAWONG, second, TALLAWONG])).toHaveLength(
      2,
    );
    expect(parseTfnswCarParkList({ facilities: [TALLAWONG] })).toHaveLength(1);
    expect(parseTfnswCarParkList({ "1": TALLAWONG, "2": second })).toHaveLength(
      2,
    );
    expect(parseTfnswCarParkList(null)).toEqual([]);
  });

  it("reads the facility index", () => {
    expect(
      parseTfnswFacilityIndex({
        "1": "Tallawong Station Car Park",
        "10": "Ashfield Car Park",
      }),
    ).toEqual(["1", "10"]);
    expect(parseTfnswFacilityIndex([{ facility_id: "3" }, "4"])).toEqual([
      "3",
      "4",
    ]);
  });
});

describe("car park readings", () => {
  const park = parseTfnswCarPark(TALLAWONG)!;
  const nearby = { latitude: -33.6925, longitude: 150.906 };

  it("uses TfNSW's thresholds: full under 1, almost full under 10%", () => {
    expect(carParkStatus(0, 100)).toBe("full");
    expect(carParkStatus(9, 100)).toBe("almost_full");
    expect(carParkStatus(10, 100)).toBe("free");
    expect(carParkStatus(null, 100)).toBe("unknown");
    expect(carParkStatus(5, 0)).toBe("unknown");
  });

  it("estimates free general spaces, and never claims to know accessible bays", () => {
    const reading = readCarPark(park, nearby, NOW)!;
    expect(reading.generalSpacesFree).toMatchObject({
      value: 14,
      state: "confirmed",
    });
    expect(reading.status).toBe("almost_full");
    expect(reading.accessibleBays).toMatchObject({
      value: null,
      state: "unknown",
      note: ACCESSIBLE_BAYS_NOT_IN_FEED,
    });
    expect(describeGeneralSpaces(reading)).toBe("~14 general spaces free");
  });

  it("clamps counters that over-run, and calls the car park full", () => {
    const overRun = { ...park, occupiedSpaces: 1050 };
    const reading = readCarPark(overRun, nearby, NOW)!;
    expect(reading.generalSpacesFree.value).toBe(0);
    expect(reading.status).toBe("full");
    expect(describeGeneralSpaces(reading)).toBe("Full (estimate)");
  });

  it("marks readings older than 15 minutes as stale with no status", () => {
    const later = new Date(NOW.getTime() + 20 * 60_000);
    const reading = readCarPark(park, nearby, later)!;
    expect(reading.generalSpacesFree.state).toBe("stale");
    expect(reading.status).toBe("unknown");
  });

  it("keeps the nearest car parks within the radius, closest first", () => {
    const far: TfnswCarPark = {
      ...park,
      facilityId: "9",
      facilityName: "Far",
      latitude: -34.5,
      longitude: 150.9,
    };
    const close: TfnswCarPark = {
      ...park,
      facilityId: "2",
      facilityName: "Close",
      latitude: -33.6926,
      longitude: 150.9061,
    };
    const result = nearestCarParks([park, far, close], nearby, NOW);
    expect(result.map((reading) => reading.facilityId)).toEqual(["2", "1"]);
  });
});

describe("listTfnswCarParks", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    clearTfnswClientCache();
    vi.stubEnv("TFNSW_API_KEY", "test-key");
    vi.stubEnv("TFNSW_CARPARK_ENABLED", "true");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  function respond(status: number, body: unknown) {
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
    );
  }

  it("is off unless both the flag and the key are set", async () => {
    vi.stubEnv("TFNSW_CARPARK_ENABLED", "false");
    await expect(listTfnswCarParks()).rejects.toThrow(/not configured/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses the consolidated list when it answers", async () => {
    fetchMock.mockImplementation((url: string) => {
      expect(url).toContain("/v1/carpark/full-list");
      return respond(200, [TALLAWONG]);
    });
    const feed = await listTfnswCarParks();
    expect(feed.parks.map((p) => p.facilityId)).toEqual(["1"]);
    expect(feed.missingFacilities).toBe(0);
    const [, init] = fetchMock.mock.calls[0]!;
    expect(init.headers.Authorization).toBe("apikey test-key");
  });

  it("falls back to the index and per-facility reads", async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes("full-list"))
        return respond(404, { error: "not found" });
      const facility = new URL(url).searchParams.get("facility");
      if (!facility)
        return respond(200, {
          "1": "Tallawong Station Car Park",
          "2": "Kellyville Station Car Park",
        });
      if (facility === "2") return respond(500, {});
      return respond(200, TALLAWONG);
    });
    const feed = await listTfnswCarParks();
    expect(feed.parks.map((p) => p.facilityId)).toEqual(["1"]);
    // Facility 2 failed: "no car park nearby" can't be claimed.
    expect(feed.missingFacilities).toBe(1);
  });

  it("treats a fallback where every facility fails as an outage, not an empty map", async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes("full-list")) return respond(404, {});
      const facility = new URL(url).searchParams.get("facility");
      if (!facility) return respond(200, { "1": "Tallawong Station Car Park" });
      return respond(503, {});
    });
    await expect(listTfnswCarParks()).rejects.toThrow(/no readable car parks/);
  });
});
