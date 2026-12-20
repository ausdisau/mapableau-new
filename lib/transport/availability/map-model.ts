/**
 * Pure: the map of what is around the destination, as layers of features.
 *
 * Positions are sent as metres east and north of the destination, rounded to
 * 10 m, not as latitude and longitude. Every feature is a public place
 * (a MapAble venue or a TfNSW car park). No person's location is mapped, and
 * transport providers are listed rather than mapped because some list a home
 * address.
 *
 * The same model feeds the drawn map and the list beside it, so the list is
 * always a full equivalent of the map.
 */
import {
  carParkAvailability,
  evidenceFromConfidence,
  venueBayReading,
  type AvailabilityState,
} from "./availability-states";
import {
  CARPARK_MAX_AGE_MS,
  describeGeneralSpaces,
  type CarParkReading,
} from "./carparks";
import type { NearbyAccessPlace, NearbyAccessResult } from "./nearby-access";
import type { EvidenceState, GeoPoint } from "./types";
import type { VenueParkingFacts } from "./venue-parking";

export const MAP_LAYERS = [
  "destination",
  "accessible_parking",
  "car_parks",
  "drop_off",
  "toilets",
  "step_free",
  "walking_rings",
] as const;

export type TransportMapLayerId = (typeof MAP_LAYERS)[number];
export type FeatureLayerId = Exclude<TransportMapLayerId, "walking_rings">;

export const MAP_LAYER_WORDS: Record<TransportMapLayerId, string> = {
  destination: "Where you're going",
  accessible_parking: "Accessible parking",
  car_parks: "Live car parks (general spaces)",
  drop_off: "Drop-off and pick-up points",
  toilets: "Accessible toilets",
  step_free: "Step-free entrances",
  walking_rings: "Distance rings",
};

/** The first view covers places up to this far; the rest are a zoom away. */
const FIRST_VIEW_MAX_M = 1000;
const FIRST_VIEW_MIN_M = 500;

/** Straight-line distance, so people can judge a transfer before they go. */
export const WALKING_RINGS_M = [200, 400, 800] as const;

export type TransportMapFeature = {
  id: string;
  layer: FeatureLayerId;
  name: string;
  /** One plain sentence: what is known here. */
  detail: string;
  /** Metres from the destination, rounded to 10 m. North is up. */
  east: number;
  north: number;
  distanceMetres: number;
  /** Null where availability doesn't apply (a toilet, an entrance). */
  availability: AvailabilityState | null;
  evidence: EvidenceState;
  source: string;
  observedAt: string | null;
  /**
   * How long a live reading counts as current after `observedAt`, so the page
   * can age it while it stays open. Null for facts that don't expire on screen.
   */
  liveForMs: number | null;
};

export type TransportMapModel = {
  features: TransportMapFeature[];
  /** Half the width of the first view, in metres. */
  extentMetres: number;
  /** Layers with nothing to draw, and why, so absence isn't read as "none". */
  notShown: Array<{ label: string; reason: string }>;
};

const EARTH_RADIUS_M = 6_371_000;

/** Local flat projection around the destination; accurate to well under 1% within 5 km. */
export function offsetMetres(
  centre: GeoPoint,
  point: GeoPoint,
): { east: number; north: number } {
  const radians = Math.PI / 180;
  const east =
    (point.longitude - centre.longitude) *
    radians *
    EARTH_RADIUS_M *
    Math.cos(centre.latitude * radians);
  const north = (point.latitude - centre.latitude) * radians * EARTH_RADIUS_M;
  const round = (value: number) => Math.round(value / 10) * 10 || 0;
  return { east: round(east), north: round(north) };
}

/** Short form of the car park board's caveat, repeated on every map entry. */
export const CAR_PARK_BAYS_NOTE =
  "General spaces only: accessible bays aren't counted in this feed.";

const SOURCE = {
  venue: "Venue's own update on MapAble",
  tfnsw: "TfNSW Car Park API",
  access: "MapAble Access Graph",
} as const;

const CONFIDENCE_WORDS: Record<EvidenceState, string> = {
  confirmed: "Checked by MapAble.",
  declared: "Said by the venue or a member, not checked.",
  unknown: "Not checked.",
  conflict: "Reports disagree.",
  stale: "Old information.",
  withdrawn: "Withdrawn.",
};

const HERE = { east: 0, north: 0, distanceMetres: 0 };

function venueFeatures(
  destinationId: string,
  venue: VenueParkingFacts,
  arriveAt: Date,
): TransportMapFeature[] {
  const features: TransportMapFeature[] = [];
  const reading = venueBayReading(venue, arriveAt);
  if (reading.state !== null && reading.decidedBy !== "nothing") {
    const free = venue.baysFreeNow;
    const total = venue.baysTotal.value;
    let detail: string;
    if (reading.decidedBy === "free_now") {
      detail =
        reading.state === "available" && free.value !== null
          ? `The venue said ${free.value} accessible ${free.value === 1 ? "bay was" : "bays were"} free near your time.`
          : reading.state === "occupied"
            ? "The venue said no accessible bay was free near your time."
            : "Reports about the venue's free bays disagree. Ask the venue.";
    } else {
      detail =
        reading.state === "awaiting_verification"
          ? "Reports about how many accessible bays the venue has disagree. Ask the venue."
          : `The venue says it has ${total} accessible ${total === 1 ? "bay" : "bays"}, but not whether one will be free.`;
    }
    features.push({
      id: `venue-bays-${destinationId}`,
      layer: "accessible_parking",
      name: "Accessible bays at the venue",
      detail,
      ...HERE,
      availability: reading.state,
      evidence: reading.evidence,
      source: SOURCE.venue,
      observedAt:
        reading.decidedBy === "free_now"
          ? free.observedAt
          : venue.baysTotal.observedAt,
      liveForMs: null,
    });
  }
  const disputed = venue.dropOff.state === "conflict";
  if (venue.dropOff.value === true || disputed) {
    features.push({
      id: `venue-dropoff-${destinationId}`,
      layer: "drop_off",
      name: "Venue drop-off point",
      detail: disputed
        ? "Reports about the venue's drop-off point disagree. Ask the venue."
        : "The venue says it has an accessible drop-off point.",
      ...HERE,
      availability: null,
      evidence: venue.dropOff.state,
      source: SOURCE.venue,
      observedAt: venue.dropOff.observedAt,
      liveForMs: null,
    });
  }
  return features;
}

function carParkFacts(reading: CarParkReading) {
  return {
    availability: carParkAvailability(reading),
    evidence: reading.generalSpacesFree.state,
    source: SOURCE.tfnsw,
    observedAt: reading.generalSpacesFree.observedAt,
    liveForMs: CARPARK_MAX_AGE_MS,
  };
}

function carParkFeature(
  centre: GeoPoint,
  reading: CarParkReading,
  point: GeoPoint,
): TransportMapFeature {
  return {
    id: `carpark-${reading.facilityId}`,
    layer: "car_parks",
    name: reading.name,
    detail: `${describeGeneralSpaces(reading)}. ${CAR_PARK_BAYS_NOTE}`,
    ...offsetMetres(centre, point),
    distanceMetres: reading.distanceMetres,
    ...carParkFacts(reading),
  };
}

function accessFeatures(
  centre: GeoPoint,
  place: NearbyAccessPlace,
  options: { atDestination: boolean; skip: ReadonlySet<FeatureLayerId> },
): TransportMapFeature[] {
  const evidence = evidenceFromConfidence(place.confidence);
  const base = {
    name: place.name,
    ...(options.atDestination
      ? HERE
      : {
          ...offsetMetres(centre, place.point),
          distanceMetres: place.distanceMetres,
        }),
    evidence,
    source: SOURCE.access,
    observedAt: null,
    liveForMs: null,
  };
  const at = options.atDestination ? "At the venue: " : "";
  const trust = CONFIDENCE_WORDS[evidence];
  const has = new Set<string>(place.features);
  const out: TransportMapFeature[] = [];
  if (
    has.has("accessible_parking") &&
    !options.skip.has("accessible_parking")
  ) {
    out.push({
      ...base,
      id: `access-parking-${place.id}`,
      layer: "accessible_parking",
      detail: `${at}Accessible parking listed. Nobody has said whether a bay is free. ${trust}`,
      // Listed bays exist; whether one is free is never known from a listing.
      availability: "unknown",
    });
  }
  if (
    (has.has("accessible_dropoff") ||
      place.category === "accessible_pickup_point") &&
    !options.skip.has("drop_off")
  ) {
    out.push({
      ...base,
      id: `access-dropoff-${place.id}`,
      layer: "drop_off",
      detail: `${at}Accessible drop-off or pick-up point listed. ${trust}`,
      availability: null,
    });
  }
  if (
    has.has("accessible_toilet") ||
    has.has("changing_places") ||
    place.category === "public_toilet"
  ) {
    out.push({
      ...base,
      id: `access-toilet-${place.id}`,
      layer: "toilets",
      detail: has.has("changing_places")
        ? `${at}Changing Places toilet listed. ${trust}`
        : has.has("accessible_toilet")
          ? `${at}Accessible toilet listed. ${trust}`
          : `${at}Public toilet. Accessibility not listed. ${trust}`,
      availability: null,
      // A public toilet with no accessibility listed is not evidence of one.
      ...(has.has("accessible_toilet") || has.has("changing_places")
        ? {}
        : { evidence: "unknown" as const }),
    });
  }
  if (has.has("step_free_entry")) {
    out.push({
      ...base,
      id: `access-stepfree-${place.id}`,
      layer: "step_free",
      detail: `${at}Step-free entrance listed. ${trust}`,
      availability: null,
    });
  }
  return out;
}

/**
 * The same feature as the page sees it at `now`: a live reading older than
 * it may be relied on is shown as stale, just as the car park board does.
 * Readings that were never confirmed are left as they are.
 */
export function ageFeature(
  feature: TransportMapFeature,
  now: number,
): TransportMapFeature {
  if (!feature.liveForMs || !feature.observedAt) return feature;
  if (feature.evidence !== "confirmed") return feature;
  const observed = Date.parse(feature.observedAt);
  if (Number.isFinite(observed) && now - observed <= feature.liveForMs) {
    return feature;
  }
  return {
    ...feature,
    evidence: "stale",
    availability: feature.availability === null ? null : "stale",
  };
}

export function buildTransportMap(input: {
  destination: {
    kind: "place" | "car_park";
    id: string;
    name: string;
    suburb: string | null;
    point: GeoPoint;
  };
  arriveAt: Date;
  venue: VenueParkingFacts | null;
  carParks: {
    enabled: boolean;
    failed: boolean;
    incomplete: boolean;
    located: Array<{ reading: CarParkReading; point: GeoPoint }>;
  };
  /** Null when the Access Graph couldn't be read. */
  access: NearbyAccessResult | null;
}): TransportMapModel {
  const { destination } = input;
  const where = destination.suburb
    ? `Where you're going, ${destination.suburb}.`
    : "Where you're going.";
  // A car park destination carries its own live reading.
  const ownReading =
    destination.kind === "car_park"
      ? input.carParks.located.find(
          ({ reading }) => reading.facilityId === destination.id,
        )?.reading
      : undefined;
  const features: TransportMapFeature[] = [
    ownReading
      ? {
          id: `destination-${destination.id}`,
          layer: "destination",
          name: destination.name,
          detail: `${where} ${describeGeneralSpaces(ownReading)}. ${CAR_PARK_BAYS_NOTE}`,
          ...HERE,
          ...carParkFacts(ownReading),
        }
      : {
          id: `destination-${destination.id}`,
          layer: "destination",
          name: destination.name,
          detail: where,
          ...HERE,
          availability: null,
          evidence: "confirmed",
          source: destination.kind === "place" ? "MapAble" : SOURCE.tfnsw,
          observedAt: null,
          liveForMs: null,
        },
  ];
  const venue = input.venue
    ? venueFeatures(destination.id, input.venue, input.arriveAt)
    : [];
  features.push(...venue);
  for (const { reading, point } of input.carParks.located) {
    if (reading === ownReading) continue;
    features.push(carParkFeature(destination.point, reading, point));
  }
  // Anything the venue published itself, including "none", wins over a
  // listing for the same place.
  // Only an answer the venue actually gave counts: an unused free-bay update
  // or a disputed drop-off doesn't hide a listing.
  const venueLayers = new Set<FeatureLayerId>();
  if (input.venue) {
    if (venueBayReading(input.venue, input.arriveAt).decidedBy !== "nothing") {
      venueLayers.add("accessible_parking");
    }
    if (
      input.venue.dropOff.value !== null &&
      input.venue.dropOff.state !== "conflict"
    ) {
      venueLayers.add("drop_off");
    }
  }
  for (const place of input.access?.places ?? []) {
    const atDestination =
      destination.kind === "place" && place.id === destination.id;
    features.push(
      ...accessFeatures(destination.point, place, {
        atDestination,
        skip: atDestination ? venueLayers : new Set(),
      }),
    );
  }

  const notShown: TransportMapModel["notShown"] = [];
  if (!input.carParks.enabled) {
    notShown.push({
      label: MAP_LAYER_WORDS.car_parks,
      reason: "Live TfNSW car park data is switched off.",
    });
  } else if (input.carParks.failed) {
    notShown.push({
      label: MAP_LAYER_WORDS.car_parks,
      reason: "TfNSW couldn't be read just now.",
    });
  } else if (input.carParks.incomplete) {
    notShown.push({
      label: MAP_LAYER_WORDS.car_parks,
      reason: "Some TfNSW car parks couldn't be read, so one may be missing.",
    });
  }
  if (input.access === null) {
    notShown.push({
      label: "Nearby accessible places",
      reason: "MapAble's place data couldn't be read just now.",
    });
  } else if (input.access.incomplete === "farther") {
    notShown.push({
      label: "Nearby accessible places",
      reason:
        "There were more places than MapAble shows at once, so some further away may be missing.",
    });
  } else if (input.access.incomplete === "unordered") {
    notShown.push({
      label: "Nearby accessible places",
      reason:
        "There were more places nearby than MapAble reads at once, so some may be missing.",
    });
  }
  notShown.push(
    {
      label: "Wheelchair-accessible vehicles",
      reason:
        "MapAble doesn't track where vehicles are. Providers say when a vehicle is free, not where it is.",
    },
    {
      label: "Transport providers",
      reason:
        "Listed on this page, not mapped, because some list a home address.",
    },
    {
      label: "Barriers, lift outages and closures",
      reason: "No source of these is connected yet. Ask the venue.",
    },
  );

  // The first view is the walkable area. Places further out are on the list,
  // and on the map after zooming out or choosing "Show on map".
  const near = features.filter(
    (feature) => feature.distanceMetres <= FIRST_VIEW_MAX_M,
  );
  const reference = near.length > 1 ? near : features;
  const furthest = reference.reduce(
    (max, feature) => Math.max(max, feature.distanceMetres),
    0,
  );
  const extentMetres = Math.min(
    FIRST_VIEW_MAX_M * 1.6,
    Math.max(FIRST_VIEW_MIN_M, Math.ceil(furthest * 1.15)),
  );

  return { features, extentMetres, notShown };
}

/** Nearest first; the destination leads anything at the same spot. */
export function sortByDistance(
  features: TransportMapFeature[],
): TransportMapFeature[] {
  const rank = (feature: TransportMapFeature) =>
    feature.layer === "destination" ? 0 : 1;
  return [...features].sort(
    (a, b) =>
      a.distanceMetres - b.distanceMetres ||
      rank(a) - rank(b) ||
      a.name.localeCompare(b.name),
  );
}

export function searchFeatures(
  features: TransportMapFeature[],
  query: string,
): TransportMapFeature[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return features;
  return features.filter(
    (feature) =>
      feature.name.toLowerCase().includes(needle) ||
      feature.detail.toLowerCase().includes(needle) ||
      MAP_LAYER_WORDS[feature.layer].toLowerCase().includes(needle),
  );
}
