import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sessionMock = vi.hoisted(() => vi.fn());
const findVenueProfile = vi.hoisted(() => vi.fn());
const findVenueClaim = vi.hoisted(() => vi.fn());
const createObservation = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api/auth-handler", () => ({ requireApiSession: sessionMock }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    accessVenueProfile: {
      findFirst: findVenueProfile,
      findUnique: vi.fn().mockResolvedValue({ ownerUserId: "user-1" }),
    },
    accessVenueClaim: {
      findFirst: findVenueClaim,
      findMany: vi.fn().mockResolvedValue([]),
    },
    accessObservationRecord: {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
    },
  },
}));
vi.mock("@/lib/access/infrastructure/observation-service", () => ({
  AccessGraphError: class AccessGraphError extends Error {
    status = 400;
  },
  createAccessObservation: createObservation,
}));

import { GET as getDemand } from "@/app/api/transport/availability/demand/route";
import { GET as getDestinations } from "@/app/api/transport/availability/destinations/route";
import { GET as getSnapshot } from "@/app/api/transport/availability/route";
import {
  DELETE as deleteWindow,
  GET as getVehicles,
  POST as postWindow,
} from "@/app/api/transport/availability/vehicles/route";
import { POST as postVenueParking } from "@/app/api/transport/availability/venue-parking/route";

const participant = { id: "user-1", primaryRole: "participant" };

describe("availability routes", () => {
  beforeEach(() => {
    sessionMock.mockReset();
    findVenueProfile.mockReset();
    findVenueClaim.mockReset();
    createObservation.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("all look absent while the flag is off, before any session read", async () => {
    vi.stubEnv("MAPABLE_TRANSPORT_AVAILABILITY_ENABLED", "false");
    const url = "http://localhost/api/transport/availability";
    const responses = await Promise.all([
      getSnapshot(
        new Request(`${url}?placeId=p&arriveAt=2026-12-21T00:00:00Z`),
      ),
      getDestinations(new Request(`${url}/destinations?q=park`)),
      getVehicles(new Request(`${url}/vehicles`)),
      postWindow(
        new Request(`${url}/vehicles`, { method: "POST", body: "{}" }),
      ),
      deleteWindow(
        new Request(`${url}/vehicles?windowId=w`, { method: "DELETE" }),
      ),
      postVenueParking(
        new Request(`${url}/venue-parking`, { method: "POST", body: "{}" }),
      ),
      getDemand(new Request(`${url}/demand`)),
    ]);
    expect(responses.map((response) => response.status)).toEqual([
      404, 404, 404, 404, 404, 404, 404,
    ]);
    expect(sessionMock).not.toHaveBeenCalled();
  });

  it("keeps demand and vehicle publishing away from participants", async () => {
    vi.stubEnv("MAPABLE_TRANSPORT_AVAILABILITY_ENABLED", "true");
    sessionMock.mockResolvedValue(participant);
    const demand = await getDemand(
      new Request("http://localhost/api/transport/availability/demand"),
    );
    expect(demand.status).toBe(403);
    const publish = await postWindow(
      new Request("http://localhost/api/transport/availability/vehicles", {
        method: "POST",
        body: JSON.stringify({
          organisationId: "o",
          vehicleId: "v",
          startAt: "2026-12-21T00:00:00Z",
          endAt: "2026-12-21T02:00:00Z",
          available: true,
        }),
      }),
    );
    expect(publish.status).toBe(403);
  });

  it("refuses venue parking from anyone who doesn't own the venue", async () => {
    vi.stubEnv("MAPABLE_TRANSPORT_AVAILABILITY_ENABLED", "true");
    sessionMock.mockResolvedValue(participant);
    findVenueProfile.mockResolvedValue(null);
    findVenueClaim.mockResolvedValue(null);
    const response = await postVenueParking(
      new Request("http://localhost/api/transport/availability/venue-parking", {
        method: "POST",
        body: JSON.stringify({ placeId: "place-1", baysTotal: 2 }),
      }),
    );
    expect(response.status).toBe(403);
    expect(createObservation).not.toHaveBeenCalled();
  });

  it("publishes venue parking for the owner as venue-reported observations", async () => {
    vi.stubEnv("MAPABLE_TRANSPORT_AVAILABILITY_ENABLED", "true");
    sessionMock.mockResolvedValue(participant);
    findVenueProfile.mockResolvedValue({ id: "profile-1" });
    findVenueClaim.mockResolvedValue(null);
    createObservation.mockResolvedValue({});
    const response = await postVenueParking(
      new Request("http://localhost/api/transport/availability/venue-parking", {
        method: "POST",
        body: JSON.stringify({
          placeId: "place-1",
          baysTotal: 2,
          baysFreeNow: 1,
          dropOffAvailable: true,
        }),
      }),
    );
    expect(response.status).toBe(201);
    expect(createObservation).toHaveBeenCalledTimes(3);
    expect(createObservation.mock.calls[0]![0]).toMatchObject({
      sourceType: "venue",
      verificationStatus: "venue_reported",
      placeId: "place-1",
      observerUserId: "user-1",
      value: 2,
    });
  });
});
