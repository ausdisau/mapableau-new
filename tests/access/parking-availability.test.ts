import { afterEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/access/parking/[id]/reports/route";
import { GET } from "@/app/api/access/parking/route";
import { filterParkingSites, findParkingSite, parkingSources } from "@/lib/access/parking/inventory";
import { listOperatorAvailability, validateOperatorAvailability } from "@/lib/access/parking/operator-availability";

const dependencies = vi.hoisted(() => ({
  session: vi.fn(),
  queryRaw: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@/lib/api/auth-handler", () => ({ requireApiSession: dependencies.session }));
vi.mock("@/lib/prisma", () => ({
  prisma: { $queryRaw: dependencies.queryRaw, $transaction: dependencies.transaction },
}));

const now = Date.parse("2026-12-20T01:00:00.000Z");
const sample = {
  externalId: "permit-bays-01",
  scope: "accessible_bays",
  restrictionActive: true,
  observedAt: new Date(now - 30_000).toISOString(),
  availableCount: 1,
  monitoredCount: 2,
};

describe("parking source separation", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("shows published Sydney inventory without implying community or live availability", async () => {
    vi.stubEnv("MAPABLE_PARKING_COMMUNITY_REPORTS", "false");
    const res = await GET(new Request("https://mapable.test/api/access/parking?centre=sydney&limit=1"));
    const result = await res.json();
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(result.total).toBeGreaterThanOrEqual(365);
    expect(result.source).toMatchObject({ publisher: "City of Sydney", live: false });
    expect(result.sites).toHaveLength(1);
    expect(result.sites[0]).toMatchObject({
      sourceKey: "city-of-sydney", operatorAvailability: null, communityReport: null,
    });
    expect(dependencies.queryRaw).not.toHaveBeenCalled();
  });

  it("bounds the public feed payload and preserves the total for paging", async () => {
    vi.stubEnv("MAPABLE_PARKING_COMMUNITY_REPORTS", "false");
    const response = await GET(new Request("https://mapable.test/api/access/parking?centre=brisbane"));
    const result = await response.json();
    expect(result.total).toBeGreaterThan(result.sites.length);
    expect(result.sites).toHaveLength(50);
    expect((await GET(new Request("https://mapable.test/api/access/parking?limit=101"))).status).toBe(400);
  });

  it("preserves stable public IDs across sources and scopes location searches to the selected centre", () => {
    const all = filterParkingSites();
    const sources = new Set(parkingSources.map(({ key }) => key));
    expect(new Set(all.map(({ id }) => id)).size).toBe(all.length);
    expect(all.every(({ sourceKey }) => sources.has(sourceKey))).toBe(true);
    expect(filterParkingSites({ centre: "sydney", q: "dawes george" }))
      .toEqual(expect.arrayContaining([expect.objectContaining({ id: "city-sydney-1" })]));
    expect(filterParkingSites({ centre: "perth", q: "dawes george" })
      .some(({ id }) => id === "city-sydney-1")).toBe(false);
  });

  it("preserves inventory during a report storage outage", async () => {
    vi.stubEnv("MAPABLE_PARKING_COMMUNITY_REPORTS", "true");
    dependencies.queryRaw.mockRejectedValueOnce(new Error("temporary failure"));
    const res = await GET(new Request("https://mapable.test/api/access/parking?centre=sydney&limit=1"));
    expect(await res.json()).toMatchObject({
      communityReportsReadable: false,
      sites: [{ operatorAvailability: null, communityReport: null }],
    });
  });

  it("publishes the community state without treating an observation as operator evidence", async () => {
    vi.stubEnv("MAPABLE_PARKING_COMMUNITY_REPORTS", "true");
    dependencies.queryRaw.mockResolvedValueOnce([{
      siteId: "city-sydney-1",
      state: "reported_available",
      reporterId: "confidential",
      observedAt: new Date(now),
      expiresAt: new Date(now + 15 * 60 * 1000),
    }]);
    const res = await GET(new Request("https://mapable.test/api/access/parking?centre=sydney&limit=1"));
    const value = await res.json();
    expect(value.sites[0]).toMatchObject({
      operatorAvailability: null,
      communityReport: { state: "reported_available", observedAt: new Date(now).toISOString() },
    });
    expect(value.sites[0].communityReport).not.toHaveProperty("reporterId");
  });

  it("requires exact designated scope, a current active restriction and a fresh timestamp", () => {
    const read = (data: unknown, externalId = sample.externalId) =>
      validateOperatorAvailability(data, externalId, "Test operator", 60_000, now);
    expect(read(sample)).toMatchObject({ state: "available", count: 1, scope: "accessible_bays" });
    expect(read({ ...sample, availableCount: 0 })).toMatchObject({ state: "full" });
    expect(read({ ...sample, scope: "whole_car_park" })).toBeNull();
    expect(read({ ...sample, restrictionActive: false })).toBeNull();
    expect(read({ ...sample, observedAt: new Date(now - 60_000).toISOString() })).toBeNull();
    expect(read({ ...sample, observedAt: new Date(now + 1).toISOString() })).toBeNull();
    expect(read({ ...sample, availableCount: 3 })).toBeNull();
    expect(read(sample, "different-operator-site")).toBeNull();
    expect(read({ ...sample, observedAt: undefined })).toBeNull();
  });

  it("loads no telemetry unless a verified adapter is configured and requires one matching record", async () => {
    const site = findParkingSite("city-sydney-1")!;
    const provider = {
      publisher: "Test operator",
      maxAgeMs: 60_000,
      siteIds: { [site.id]: sample.externalId },
      read: vi.fn().mockResolvedValue([sample]),
    };
    vi.spyOn(Date, "now").mockReturnValue(now);
    expect((await listOperatorAvailability([site])).size).toBe(0);
    expect((await listOperatorAvailability([site], [provider])).get(site.id))
      .toMatchObject({ publisher: "Test operator", state: "available" });
    provider.read.mockResolvedValueOnce([sample, sample]);
    expect((await listOperatorAvailability([site], [provider])).size).toBe(0);
    expect((await listOperatorAvailability([site], [provider, provider])).size).toBe(0);
  });
});

describe("community report POST boundary", () => {
  const origin = "https://mapable.test";
  const submit = (body: unknown, caller = origin) => {
    const payload = JSON.stringify(body);
    return POST(new Request(origin + "/api/access/parking/city-sydney-1/reports", {
      method: "POST",
      headers: {
        "origin": caller,
        "content-type": "application/json",
        "content-length": String(new TextEncoder().encode(payload).length),
      },
      body: payload,
    }), { params: Promise.resolve({ id: "city-sydney-1" }) });
  };

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("disables the publisher by default and rejects cross-origin browser writes", async () => {
    vi.stubEnv("MAPABLE_PARKING_COMMUNITY_REPORTS", undefined);
    expect((await submit({ state: "reported_available" })).status).toBe(503);
    vi.stubEnv("MAPABLE_PARKING_COMMUNITY_REPORTS", "true");
    expect((await submit({ state: "reported_available" }, "https://elsewhere.test")).status).toBe(403);
    expect(dependencies.session).not.toHaveBeenCalled();
  });

  it("requires sign-in and rejects client timing, author and operator fields", async () => {
    vi.stubEnv("MAPABLE_PARKING_COMMUNITY_REPORTS", "true");
    dependencies.session.mockResolvedValueOnce(new Response(null, { status: 401 }));
    expect((await submit({ state: "reported_available" })).status).toBe(401);

    dependencies.session.mockResolvedValue({ id: "signed-in" });
    expect((await submit({ state: "available", operatorAvailability: sample })).status).toBe(400);
    expect((await submit({ state: "reported_available", actorId: "another" })).status).toBe(400);
    expect((await submit({ state: "reported_full", observedAt: sample.observedAt })).status).toBe(400);
    expect((await submit({ state: "reported_full", note: "a".repeat(300) })).status).toBe(413);
    expect(dependencies.transaction).not.toHaveBeenCalled();
  });
});
