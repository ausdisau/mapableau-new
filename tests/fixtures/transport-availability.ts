import type { ProviderWorkspace } from "@/lib/transport/availability/provider-workspace";
import type { ParticipantSnapshot } from "@/lib/transport/availability/snapshot";

const now = Date.parse("2026-12-20T03:00:00.000Z");
const iso = (minutesFromNow: number) =>
  new Date(now + minutesFromNow * 60_000).toISOString();

export const destinations = {
  options: [
    {
      kind: "place",
      id: "place-1",
      name: "Riverside Community Theatre (sample)",
      detail: "Parramatta",
    },
    {
      kind: "place",
      id: "place-2",
      name: "Riverside Library (sample)",
      detail: "Parramatta",
    },
    {
      kind: "car_park",
      id: "31",
      name: "Sample Station Car Park",
      detail: "TfNSW car park, Parramatta",
    },
  ],
};

const reading = (
  id: string,
  name: string,
  distance: number,
  free: number,
  total: number,
  status: "free" | "almost_full" | "full",
  minutesAgo = 2,
) => ({
  facilityId: id,
  name,
  suburb: "Parramatta",
  distanceMetres: distance,
  status,
  totalGeneralSpaces: total,
  generalSpacesFree: {
    source: "tfnsw_carpark",
    value: free,
    state: "confirmed",
    observedAt: iso(-minutesAgo),
    note: "Estimated from TfNSW entry and exit counters. Counters can drift.",
  },
  accessibleBays: {
    source: "tfnsw_carpark",
    value: null,
    state: "unknown",
    observedAt: null,
    note: "TfNSW does not count accessible bays in this feed, so nobody can say from it whether one is free.",
  },
});

export const snapshot: ParticipantSnapshot = {
  ok: true,
  destination: {
    kind: "place",
    id: "place-1",
    name: "Riverside Community Theatre (sample)",
    suburb: "Parramatta",
  },
  arriveAt: iso(75),
  generatedAt: iso(0),
  summary: { total: 7, known: 5, met: 3, unknown: 2 },
  rows: [
    {
      id: "accessible-bay",
      label: "An accessible bay at the venue when you arrive",
      explanation:
        "The venue said 2 accessible bays were free at 10:20 am. Published by the venue. MapAble has not checked it.",
      known: true,
      met: "yes",
      evidence: "declared",
      sources: ["Venue's own update on MapAble"],
    },
    {
      id: "drop-off",
      label: "An accessible drop-off point",
      explanation:
        "The venue says there is one. Published by the venue. MapAble has not checked it.",
      known: true,
      met: "yes",
      evidence: "declared",
      sources: ["Venue's own update on MapAble"],
    },
    {
      id: "car-parks",
      label: "General spaces at nearby commuter car parks, right now",
      explanation:
        "Sample Station Car Park (650 m away): ~14 general spaces free. These are estimates for general spaces only. Accessible bays aren't counted in this feed. This is the count now, not when you arrive.",
      known: true,
      met: "yes",
      evidence: "confirmed",
      sources: ["TfNSW Car Park API"],
    },
    {
      id: "vehicles",
      label: "A wheelchair-accessible vehicle declared free around your time",
      explanation:
        "Providers have published windows, but none covers your time with a wheelchair-accessible vehicle. Declared by transport providers on MapAble. Nothing is held until a provider accepts your request.",
      known: true,
      met: "no",
      evidence: "declared",
      sources: ["Transport providers on MapAble"],
    },
    {
      id: "ndis-providers",
      label: "NDIS-listed transport providers within 15 km",
      explanation:
        "12 outlets listed. Listed in the NDIA Provider Finder for travel and transport. A listing is not a check of quality or availability.",
      known: true,
      met: "yes",
      evidence: "stale",
      sources: ["NDIA Provider Finder"],
    },
    {
      id: "price-limits",
      label: "NDIS price limits for transport",
      explanation:
        "No applied NDIS catalogue on MapAble has transport price limits yet. Check the NDIS Pricing Arrangements.",
      known: false,
      met: "not_applicable",
      evidence: "unknown",
      sources: ["NDIS support catalogue"],
    },
    {
      id: "transport-budget",
      label: "Your NDIS transport budget",
      explanation:
        "No stored consent allows MapAble to read this from the NDIA, so it is unknown. Your plan or your plan manager can tell you.",
      known: false,
      met: "not_applicable",
      evidence: "unknown",
      sources: ["NDIA (no approved API access)"],
    },
  ],
  carParks: {
    enabled: true,
    failed: false,
    incomplete: false,
    readings: [
      reading("31", "Sample Station Car Park", 650, 14, 1004, "almost_full"),
      reading("32", "Sample North Commuter Car Park", 1400, 236, 410, "free"),
      reading("33", "Sample East Car Park", 2700, 0, 180, "full", 4),
    ] as ParticipantSnapshot["carParks"]["readings"],
  },
  venue: null,
  vehicleOffers: [],
  priceLimits: [
    {
      code: "02_051_0108_1_1",
      name: "Activity Based Transport (sample row)",
      unit: "km",
      priceLimitCents: 97,
    },
  ],
  providers: [
    {
      id: "p1",
      name: "Sample Access Rides",
      suburbOrAddress: "12 Sample St, Parramatta NSW",
      distanceMetres: 1800,
      phone: "02 9000 0000",
      website: null,
    },
    {
      id: "p2",
      name: "Sample Community Transport (Westmead)",
      suburbOrAddress: "Westmead NSW",
      distanceMetres: 3900,
      phone: null,
      website: null,
    },
  ],
};

const venueFacts = (
  total: number | null,
  free: number | null,
  freeMinutesAgo: number | null,
  dropOff: boolean | null,
) => ({
  baysTotal:
    total === null
      ? {
          source: "venue_declared",
          value: null,
          state: "unknown",
          observedAt: null,
          note: "The venue has not published this.",
        }
      : {
          source: "venue_declared",
          value: total,
          state: "declared",
          observedAt: iso(-60 * 24 * 3),
          note: "Published by the venue. MapAble has not checked it.",
        },
  baysFreeNow:
    free === null
      ? {
          source: "venue_declared",
          value: null,
          state: "unknown",
          observedAt: null,
          note: "The venue has not published this.",
        }
      : {
          source: "venue_declared",
          value: free,
          state: (freeMinutesAgo ?? 0) > 120 ? "stale" : "declared",
          observedAt: iso(-(freeMinutesAgo ?? 0)),
          note: "Published by the venue.",
        },
  dropOff:
    dropOff === null
      ? {
          source: "venue_declared",
          value: null,
          state: "unknown",
          observedAt: null,
          note: "Not said.",
        }
      : {
          source: "venue_declared",
          value: dropOff,
          state: "declared",
          observedAt: iso(-60 * 24 * 3),
          note: "Published by the venue.",
        },
  note: null,
});

export const workspace: ProviderWorkspace = {
  operator: {
    organisationId: "org-1",
    organisations: [{ id: "org-1", name: "Sample Access Rides" }],
    canManage: true,
    commissionRegisterUrl:
      "https://www.ndiscommission.gov.au/provider-registration/find-registered-provider",
    standingRows: [
      {
        id: "provider-finder",
        label: "Listed in the NDIA Provider Finder for travel and transport",
        explanation: "Provider Finder lists your ABN for travel and transport.",
        known: true,
        met: "yes",
        evidence: "confirmed",
        sources: ["NDIA Provider Finder"],
      },
      {
        id: "registration-claimed",
        label: "NDIS registration you've told MapAble about",
        explanation:
          "Registration number 4-0000-0000. Your organisation says it is NDIS registered. MapAble has not checked the Commission register.",
        known: true,
        met: "yes",
        evidence: "declared",
        sources: ["Your organisation profile"],
      },
      {
        id: "commission-register",
        label: "NDIS Commission register",
        explanation:
          "The Commission's register has no API. Search it yourself; MapAble does not check it or claim you're registered.",
        known: false,
        met: "unknown",
        evidence: "unknown",
        sources: ["NDIS Commission Provider Register (search)"],
      },
    ],
    vehicles: [
      {
        id: "v1",
        displayName: "WAV 1 · Hiace (sample)",
        registrationNumber: "SAMPLE1",
        active: true,
        features: {
          wheelchairAccessible: true,
          ramp: true,
          lift: false,
          hoist: false,
        },
        windows: [
          { id: "w1", startAt: iso(60), endAt: iso(60 * 9), available: true },
          {
            id: "w2",
            startAt: iso(60 * 26),
            endAt: iso(60 * 30),
            available: false,
          },
        ],
      },
      {
        id: "v2",
        displayName: "Sedan 2 (sample)",
        registrationNumber: null,
        active: true,
        features: {
          wheelchairAccessible: false,
          ramp: false,
          lift: false,
          hoist: false,
        },
        windows: [],
      },
    ],
    demand: {
      cells: [
        {
          suburb: "Parramatta",
          timeBand: "morning",
          need: "wheelchair_vehicle",
          count: 14,
          suppressed: false,
        },
        {
          suburb: "Westmead",
          timeBand: "midday",
          need: "other",
          count: 9,
          suppressed: false,
        },
        {
          suburb: "Blacktown",
          timeBand: "afternoon",
          need: "wheelchair_vehicle",
          count: 6,
          suppressed: false,
        },
      ],
      k: 5,
      windowDays: 28,
      suppressedCells: 11,
      note: "Trip requests made on MapAble in the last 28 days, by destination suburb and time of day. Groups smaller than 5 are hidden so nobody can be picked out.",
    },
  },
  venues: [
    {
      id: "place-1",
      name: "Riverside Community Theatre (sample)",
      suburb: "Parramatta",
      facts: venueFacts(3, 1, 150, true),
    },
  ],
} as ProviderWorkspace;
