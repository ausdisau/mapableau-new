/**
 * Pure and browser-safe: the four answers a participant reads first, before
 * the full ledger. Each is one plain sentence, an availability state where
 * one applies, and the evidence state behind it. Nothing here adds a fact the
 * ledger doesn't already hold; it only puts the answer first.
 */
import {
  carParkAvailability,
  venueBayReading,
  type AvailabilityState,
} from "./availability-states";
import {
  CARPARK_MAX_AGE_MS,
  describeGeneralSpaces,
  type CarParkReading,
} from "./carparks";
import { formatDistance } from "./geo";
import type { ParticipantSnapshot } from "./snapshot";
import { formatSydneyClock } from "./sydney-clock";
import type { EvidenceState } from "./types";

export type GlanceTarget = "parking" | "transport" | "around" | "ledger";

export type GlanceAnswer = {
  id: "venue_bays" | "car_parks" | "vehicle" | "drop_off";
  question: string;
  answer: string;
  /** Null where availability doesn't apply (a drop-off point exists or not). */
  availability: AvailabilityState | null;
  evidence: EvidenceState;
  /** Where on the page the detail is. */
  target: GlanceTarget;
};

function venueBays(snapshot: ParticipantSnapshot): GlanceAnswer {
  const base = {
    id: "venue_bays" as const,
    question: "An accessible bay at the venue",
    target: "ledger" as const,
  };
  const venue = snapshot.venue;
  if (snapshot.destination.kind === "car_park" || !venue) {
    return {
      ...base,
      answer:
        snapshot.destination.kind === "car_park"
          ? "This is a car park. TfNSW doesn't count its accessible bays, so nobody can say from MapAble whether one is free."
          : "MapAble couldn't read the venue's parking just now.",
      availability: "unknown",
      evidence: "unknown",
    };
  }
  // The same rule as the ledger row, so the first answer never contradicts it.
  const reading = venueBayReading(venue, new Date(snapshot.arriveAt));
  const free = venue.baysFreeNow;
  const total = venue.baysTotal.value;
  const at = free.observedAt ? ` at ${formatSydneyClock(free.observedAt)}` : "";
  let answer: string;
  if (reading.decidedBy === "free_now") {
    answer =
      reading.state === "available"
        ? `The venue said ${free.value} ${free.value === 1 ? "was" : "were"} free${at}. Bays can't be booked.`
        : reading.state === "occupied"
          ? `The venue said none were free${at}.`
          : "Reports about the venue's free bays disagree. Ask the venue.";
  } else if (reading.decidedBy === "bay_count") {
    answer =
      reading.state === null
        ? "The venue says it has no accessible bays."
        : reading.state === "awaiting_verification"
          ? "Reports about how many accessible bays the venue has disagree. Ask the venue."
          : `The venue has ${total} accessible ${total === 1 ? "bay" : "bays"}, but hasn't said whether one will be free near your time.${reading.evidence === "stale" ? " That count is old." : ""}`;
  } else {
    answer =
      "The venue hasn't published its accessible parking. Ask before you go.";
  }
  return {
    ...base,
    answer,
    availability: reading.state,
    evidence: reading.evidence,
  };
}

/** Whether a reading still counts as current, judged at `now` as the board does. */
function freshAt(reading: CarParkReading, now: number): boolean {
  const fact = reading.generalSpacesFree;
  if (fact.state !== "confirmed" || !fact.observedAt) return false;
  const observed = Date.parse(fact.observedAt);
  return Number.isFinite(observed) && now - observed <= CARPARK_MAX_AGE_MS;
}

function carParks(snapshot: ParticipantSnapshot, now: number): GlanceAnswer {
  // When the trip is to a car park, the card is about that car park.
  const toCarPark = snapshot.destination.kind === "car_park";
  const base = {
    id: "car_parks" as const,
    question: toCarPark
      ? "General spaces at this car park"
      : "General spaces at a commuter car park nearby",
    target: "parking" as const,
  };
  const feed = snapshot.carParks;
  const readings = toCarPark
    ? feed.readings.filter(
        (reading) => reading.facilityId === snapshot.destination.id,
      )
    : feed.readings;
  // A partial read can't say the nearest one shown is the nearest there is.
  const partial =
    feed.incomplete && !toCarPark
      ? " Some car parks couldn't be read, so a closer one may be missing."
      : "";
  const place = (reading: CarParkReading) =>
    toCarPark
      ? reading.name
      : `${reading.name}, ${formatDistance(reading.distanceMetres)} away`;
  if (!feed.enabled) {
    return {
      ...base,
      answer: "Live car park data isn't switched on here yet.",
      availability: "unknown",
      evidence: "unknown",
    };
  }
  if (feed.failed) {
    return {
      ...base,
      answer: "TfNSW didn't answer just now. Try again in a minute.",
      availability: "unknown",
      evidence: "unknown",
    };
  }
  if (readings.length === 0) {
    if (toCarPark) {
      return {
        ...base,
        answer: feed.incomplete
          ? "TfNSW didn't answer for this car park just now. Try again in a minute."
          : "TfNSW sent no reading for this car park.",
        availability: "unknown",
        evidence: "unknown",
      };
    }
    return feed.incomplete
      ? {
          ...base,
          answer:
            "Some car parks couldn't be read, so MapAble can't say whether one is nearby.",
          availability: "unknown",
          evidence: "unknown",
        }
      : {
          ...base,
          answer: "There's no TfNSW commuter car park within 3 km.",
          availability: null,
          evidence: "confirmed",
        };
  }
  const fresh = readings.find((reading) => freshAt(reading, now));
  if (fresh) {
    return {
      ...base,
      answer: `${describeGeneralSpaces(fresh)} at ${place(fresh)}. That's now, not when you arrive, and accessible bays aren't counted.${partial}`,
      availability: carParkAvailability(fresh),
      evidence: "confirmed",
    };
  }
  // Nothing current: say so, and never call an old count "now".
  const nearest = readings[0]!;
  const fact = nearest.generalSpacesFree;
  if (fact.value === null) {
    return {
      ...base,
      answer: `TfNSW sent no usable count for ${place(nearest)}.${partial}`,
      availability: "unknown",
      evidence: "unknown",
    };
  }
  return {
    ...base,
    answer: `The latest reading for ${place(nearest)}${fact.observedAt ? `, is from ${formatSydneyClock(fact.observedAt)}` : ""}. It's too old to rely on. Check again for a current count.${partial}`,
    availability: "stale",
    evidence: "stale",
  };
}

function vehicle(snapshot: ParticipantSnapshot): GlanceAnswer {
  const row = snapshot.rows.find((candidate) => candidate.id === "vehicles");
  const offers = snapshot.vehicleOffers;
  const vehicles = offers.reduce((sum, offer) => sum + offer.vehicleCount, 0);
  const question =
    row?.label.replace(" declared free", "") ?? "A vehicle around your time";
  const base = {
    id: "vehicle" as const,
    question,
    target: "transport" as const,
  };
  if (!row || !row.known) {
    // The source couldn't be read, or says nothing: not the same as "none".
    return {
      ...base,
      answer:
        row?.explanation ??
        "MapAble couldn't read providers' vehicle times just now.",
      availability: "unknown",
      evidence: "unknown",
    };
  }
  if (vehicles > 0) {
    return {
      ...base,
      answer: `${offers.length} ${offers.length === 1 ? "provider says" : "providers say"} ${vehicles} ${vehicles === 1 ? "vehicle is" : "vehicles are"} free around your time. Nothing is held until a provider accepts your request.`,
      availability: "available",
      evidence: row.evidence,
    };
  }
  return {
    ...base,
    // Not "Occupied": no provider saying a vehicle is free isn't a reading that none is.
    answer:
      "Providers have published times, but none covers yours with a suitable vehicle. You can still ask providers.",
    availability: "unknown",
    evidence: row.evidence,
  };
}

function dropOff(snapshot: ParticipantSnapshot): GlanceAnswer {
  const row = snapshot.rows.find((candidate) => candidate.id === "drop-off");
  // Listed points, including one listed at the venue itself; not the
  // venue's own update, which the row already reports.
  const listed = snapshot.map.features.filter(
    (feature) =>
      feature.layer === "drop_off" && !feature.id.startsWith("venue-dropoff-"),
  );
  const closest = listed.sort((a, b) => a.distanceMetres - b.distanceMetres)[0];
  const elsewhere = !closest
    ? ""
    : closest.distanceMetres === 0 && snapshot.destination.kind === "place"
      ? " A drop-off or pick-up point is listed at the venue, but the venue hasn't confirmed it."
      : ` A listed drop-off or pick-up point is ${formatDistance(closest.distanceMetres)} away.`;
  const base = {
    id: "drop_off" as const,
    question: "An accessible drop-off point",
    availability: null,
    target: "around" as const,
  };
  if (snapshot.destination.kind === "car_park") {
    return {
      ...base,
      answer: `This is a car park. MapAble has no drop-off information for it.${elsewhere}`,
      evidence: "unknown",
    };
  }
  if (row?.evidence === "conflict") {
    return {
      ...base,
      answer: `Reports about the venue's drop-off point disagree. Ask the venue.${elsewhere}`,
      evidence: "conflict",
    };
  }
  if (!row || row.met === "unknown") {
    return {
      ...base,
      answer: `The venue hasn't said.${elsewhere}`,
      evidence: row?.evidence ?? "unknown",
    };
  }
  return {
    ...base,
    answer:
      row.met === "yes"
        ? "The venue says there is one."
        : `The venue says there isn't one.${elsewhere}`,
    evidence: row.evidence,
  };
}

/** `now` ages live readings while the page stays open, as the board does. */
export function buildAtAGlance(
  snapshot: ParticipantSnapshot,
  now: number,
): GlanceAnswer[] {
  return [
    venueBays(snapshot),
    carParks(snapshot, now),
    vehicle(snapshot),
    dropOff(snapshot),
  ];
}
