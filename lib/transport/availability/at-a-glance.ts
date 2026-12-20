/**
 * Pure and browser-safe: the four answers a participant reads first, before
 * the full ledger. Each is one plain sentence, an availability state where
 * one applies, and the evidence state behind it. Nothing here adds a fact the
 * ledger doesn't already hold; it only puts the answer first.
 */
import {
  carParkAvailability,
  venueBayAvailability,
  type AvailabilityState,
} from "./availability-states";
import { describeGeneralSpaces } from "./carparks";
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
  const state = venueBayAvailability(venue, new Date(snapshot.arriveAt));
  const free = venue.baysFreeNow;
  const total = venue.baysTotal.value;
  const evidence = free.value !== null ? free.state : venue.baysTotal.state;
  const at = free.observedAt ? formatSydneyClock(free.observedAt) : null;
  let answer: string;
  switch (state) {
    case null:
      answer = "The venue says it has no accessible bays.";
      break;
    case "available":
      answer = `The venue said ${free.value} ${free.value === 1 ? "was" : "were"} free${at ? ` at ${at}` : ""}. Bays can't be booked.`;
      break;
    case "occupied":
      answer = `The venue said none were free${at ? ` at ${at}` : ""}.`;
      break;
    case "stale":
      answer = "The venue's last free-bay update is too old to rely on.";
      break;
    case "awaiting_verification":
      answer = "Reports about the venue's bays disagree. Ask the venue.";
      break;
    default:
      answer =
        total !== null && total > 0
          ? `The venue has ${total} accessible ${total === 1 ? "bay" : "bays"}, but hasn't said whether one will be free near your time.`
          : "The venue hasn't published its accessible parking. Ask before you go.";
  }
  return {
    ...base,
    answer,
    availability: state,
    evidence: state === null ? venue.baysTotal.state : evidence,
  };
}

function carParks(snapshot: ParticipantSnapshot): GlanceAnswer {
  const base = {
    id: "car_parks" as const,
    question: "General spaces at a commuter car park nearby",
    target: "parking" as const,
  };
  const feed = snapshot.carParks;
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
  if (feed.readings.length === 0) {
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
  const nearest =
    feed.readings.find(
      (reading) => reading.generalSpacesFree.state === "confirmed",
    ) ?? feed.readings[0]!;
  return {
    ...base,
    answer: `${describeGeneralSpaces(nearest)} at ${nearest.name}, ${formatDistance(nearest.distanceMetres)} away. That's now, not when you arrive, and accessible bays aren't counted.`,
    availability: carParkAvailability(nearest),
    evidence: nearest.generalSpacesFree.state,
  };
}

function vehicle(snapshot: ParticipantSnapshot): GlanceAnswer {
  const row = snapshot.rows.find((candidate) => candidate.id === "vehicles");
  const offers = snapshot.vehicleOffers;
  const vehicles = offers.reduce((sum, offer) => sum + offer.vehicleCount, 0);
  const question =
    row?.label.replace(" declared free", "") ?? "A vehicle around your time";
  if (vehicles > 0) {
    return {
      id: "vehicle",
      question,
      answer: `${offers.length} ${offers.length === 1 ? "provider says" : "providers say"} ${vehicles} ${vehicles === 1 ? "vehicle is" : "vehicles are"} free around your time. Nothing is held until a provider accepts your request.`,
      availability: "available",
      evidence: row?.evidence ?? "declared",
      target: "transport",
    };
  }
  return {
    id: "vehicle",
    question,
    // Not "Occupied": nobody saying a vehicle is free isn't a reading that none is.
    answer:
      "No provider on MapAble has said a suitable vehicle is free around your time. You can still ask providers.",
    availability: "unknown",
    evidence: row?.evidence ?? "unknown",
    target: "transport",
  };
}

function dropOff(snapshot: ParticipantSnapshot): GlanceAnswer {
  const row = snapshot.rows.find((candidate) => candidate.id === "drop-off");
  const nearby = snapshot.map.features.filter(
    (feature) => feature.layer === "drop_off" && feature.distanceMetres > 0,
  );
  const closest = nearby.sort((a, b) => a.distanceMetres - b.distanceMetres)[0];
  const elsewhere = closest
    ? ` A listed drop-off point is ${formatDistance(closest.distanceMetres)} away.`
    : "";
  const base = {
    id: "drop_off" as const,
    question: "An accessible drop-off point",
    availability: null,
    target: "around" as const,
  };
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

export function buildAtAGlance(snapshot: ParticipantSnapshot): GlanceAnswer[] {
  return [
    venueBays(snapshot),
    carParks(snapshot),
    vehicle(snapshot),
    dropOff(snapshot),
  ];
}
