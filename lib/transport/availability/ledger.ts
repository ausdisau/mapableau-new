/**
 * Pure: turns availability facts into evidence-ledger rows, in the same
 * Known / Met / Evidence language as the care check. "Met" answers the
 * participant's question for that row; "Evidence" says how far to trust it.
 */
import type { CategoryBudget, NdisEvidence } from "@/lib/ndis/sdk";

import { describeGeneralSpaces, type CarParkReading } from "./carparks";
import { formatDistance } from "./geo";
import type { NearbyProviders, TransportPriceLimit } from "./ndis";
import { formatSydneyClock } from "./sydney-clock";
import type { AvailabilityFact, EvidenceState } from "./types";
import type { DeclaredVehicleOffer } from "./vehicles";
import {
  BAYS_FREE_NOW_MAX_AGE_MS,
  type VenueParkingFacts,
} from "./venue-parking";

export type AvailabilityLedgerRow = {
  id: string;
  label: string;
  explanation: string;
  known: boolean;
  met: "yes" | "no" | "unknown" | "not_applicable";
  evidence: EvidenceState;
  sources?: string[];
};

export type LedgerInputs = {
  arriveAt: Date;
  destinationKind: "place" | "car_park";
  venue: VenueParkingFacts | null;
  carParks: {
    enabled: boolean;
    readings: CarParkReading[];
    failed: boolean;
    incomplete?: boolean;
  };
  vehicles: AvailabilityFact<DeclaredVehicleOffer[]>;
  needsWheelchairVehicle: boolean;
  priceLimits: AvailabilityFact<TransportPriceLimit[]>;
  providers: AvailabilityFact<NearbyProviders>;
  budget: NdisEvidence<CategoryBudget>;
};

const SOURCE_WORDS = {
  venue: "Venue's own update on MapAble",
  tfnsw: "TfNSW Car Park API",
  providers: "Transport providers on MapAble",
  catalogue: "NDIS support catalogue",
  finder: "NDIA Provider Finder",
  ndia: "NDIA (no approved API access)",
} as const;

function known(state: EvidenceState) {
  return (
    state === "confirmed" ||
    state === "declared" ||
    state === "stale" ||
    state === "conflict"
  );
}

function money(cents: number) {
  return new Intl.NumberFormat("en-AU", {
    style: "currency",
    currency: "AUD",
  }).format(cents / 100);
}

function accessibleBayRow(
  venue: VenueParkingFacts | null,
  arriveAt: Date,
): AvailabilityLedgerRow {
  const base = {
    id: "accessible-bay",
    label: "An accessible bay at the venue when you arrive",
    sources: [SOURCE_WORDS.venue],
  };
  if (!venue) {
    return {
      ...base,
      explanation:
        "This is a car park, not a venue on MapAble. See the car park reading below; it doesn't count accessible bays.",
      known: false,
      met: "unknown",
      evidence: "unknown",
    };
  }
  const freeNow = venue.baysFreeNow;
  const observed = freeNow.observedAt ? Date.parse(freeNow.observedAt) : NaN;
  const coversArrival =
    Number.isFinite(observed) &&
    Math.abs(arriveAt.getTime() - observed) <= BAYS_FREE_NOW_MAX_AGE_MS;
  if (
    freeNow.value !== null &&
    (freeNow.state === "declared" || freeNow.state === "conflict") &&
    coversArrival
  ) {
    return {
      ...base,
      explanation:
        freeNow.value > 0
          ? `The venue said ${freeNow.value} accessible ${freeNow.value === 1 ? "bay was" : "bays were"} free at ${formatSydneyClock(freeNow.observedAt!)}. ${freeNow.note}`
          : `The venue said no accessible bay was free at ${formatSydneyClock(freeNow.observedAt!)}. ${freeNow.note}`,
      known: true,
      met:
        freeNow.state === "conflict"
          ? "unknown"
          : freeNow.value > 0
            ? "yes"
            : "no",
      evidence: freeNow.state,
    };
  }
  const total = venue.baysTotal;
  if (total.value !== null && known(total.state)) {
    return {
      ...base,
      explanation:
        total.value > 0
          ? `The venue says it has ${total.value} accessible ${total.value === 1 ? "bay" : "bays"}, but hasn't said whether one is free near your time. ${total.note}`
          : `The venue says it has no accessible bays. ${total.note}`,
      known: true,
      // A disputed count can't settle the question either way.
      met: total.value > 0 || total.state === "conflict" ? "unknown" : "no",
      evidence: total.state,
    };
  }
  return {
    ...base,
    explanation:
      "The venue hasn't published its accessible parking on MapAble. Ask the venue before you go.",
    known: false,
    met: "unknown",
    evidence: "unknown",
  };
}

function dropOffRow(
  venue: VenueParkingFacts | null,
): AvailabilityLedgerRow | null {
  if (!venue) return null;
  const fact = venue.dropOff;
  return {
    id: "drop-off",
    label: "An accessible drop-off point",
    explanation:
      fact.value === null
        ? fact.note
        : `${fact.value ? "The venue says there is one." : "The venue says there isn't one."} ${fact.note}`,
    known: fact.value !== null,
    met:
      fact.value === null || fact.state === "conflict"
        ? "unknown"
        : fact.value
          ? "yes"
          : "no",
    evidence: fact.state,
    sources: [SOURCE_WORDS.venue],
  };
}

/** A live count is about now; say so when the trip is later than that. */
const LIVE_COUNT_HORIZON_MS = 30 * 60 * 1000;

function carParkRow(
  carParks: LedgerInputs["carParks"],
  arriveAt: Date,
): AvailabilityLedgerRow {
  const base = {
    id: "car-parks",
    label: "General spaces at nearby commuter car parks, right now",
    sources: [SOURCE_WORDS.tfnsw],
  };
  if (!carParks.enabled) {
    return {
      ...base,
      explanation: "Live car park data isn't switched on here yet.",
      known: false,
      met: "unknown",
      evidence: "unknown",
    };
  }
  if (carParks.failed) {
    return {
      ...base,
      explanation: "TfNSW didn't answer just now. Try again in a minute.",
      known: false,
      met: "unknown",
      evidence: "unknown",
    };
  }
  if (carParks.readings.length === 0 && carParks.incomplete) {
    return {
      ...base,
      explanation:
        "TfNSW didn't answer for some car parks just now, so MapAble can't say whether one is nearby. Try again in a minute.",
      known: false,
      met: "unknown",
      evidence: "unknown",
    };
  }
  if (carParks.readings.length === 0) {
    return {
      ...base,
      explanation:
        "There's no TfNSW commuter car park within 3 km of this place.",
      known: true,
      met: "not_applicable",
      evidence: "confirmed",
    };
  }
  const fresh = carParks.readings.filter(
    (reading) => reading.generalSpacesFree.state === "confirmed",
  );
  // Describe the nearest reading that backs the evidence shown, not a stale one.
  const nearest = fresh[0] ?? carParks.readings[0]!;
  const summary = `${nearest.name} (${formatDistance(nearest.distanceMetres)} away): ${describeGeneralSpaces(nearest)}.`;
  const evidence: EvidenceState =
    fresh.length > 0
      ? "confirmed"
      : carParks.readings.some((r) => r.generalSpacesFree.state === "stale")
        ? "stale"
        : "unknown";
  const met =
    fresh.length === 0
      ? "unknown"
      : fresh.some(
            (reading) =>
              reading.status === "free" || reading.status === "almost_full",
          )
        ? "yes"
        : "no";
  const observed = nearest.generalSpacesFree.observedAt
    ? Date.parse(nearest.generalSpacesFree.observedAt)
    : NaN;
  const later =
    Number.isFinite(observed) &&
    arriveAt.getTime() - observed > LIVE_COUNT_HORIZON_MS
      ? " This is the count now, not when you arrive."
      : "";
  return {
    ...base,
    explanation: `${summary} These are estimates for general spaces only. Accessible bays aren't counted in this feed.${later}${carParks.incomplete ? " Some car parks couldn't be read just now." : ""}`,
    known: fresh.length > 0,
    met,
    evidence,
  };
}

function vehicleRow(
  vehicles: LedgerInputs["vehicles"],
  needsWheelchairVehicle: boolean,
): AvailabilityLedgerRow {
  const kind = needsWheelchairVehicle
    ? "wheelchair-accessible vehicle"
    : "vehicle";
  const offers = vehicles.value ?? [];
  const count = offers.reduce((sum, offer) => sum + offer.vehicleCount, 0);
  return {
    id: "vehicles",
    label: `A ${kind} declared free around your time`,
    explanation:
      vehicles.state === "unknown"
        ? vehicles.note
        : count > 0
          ? `${count} ${count === 1 ? kind : `${kind}s`} from ${offers.length} ${offers.length === 1 ? "provider" : "providers"}. ${vehicles.note}`
          : `Providers have published windows, but none covers your time with a ${kind}. ${vehicles.note}`,
    known: vehicles.state !== "unknown",
    met: vehicles.state === "unknown" ? "unknown" : count > 0 ? "yes" : "no",
    evidence: vehicles.state,
    sources: [SOURCE_WORDS.providers],
  };
}

function priceRow(prices: LedgerInputs["priceLimits"]): AvailabilityLedgerRow {
  const first = prices.value?.[0];
  return {
    id: "price-limits",
    label: "NDIS price limits for transport",
    explanation: first
      ? `${first.name} (${first.code}): up to ${money(first.priceLimitCents)}${first.unit ? ` per ${first.unit}` : ""}.${prices.value!.length > 1 ? ` ${prices.value!.length - 1} more below.` : ""} ${prices.note}`
      : prices.note,
    known: known(prices.state),
    met: "not_applicable",
    evidence: prices.state,
    sources: [SOURCE_WORDS.catalogue],
  };
}

function budgetRow(budget: LedgerInputs["budget"]): AvailabilityLedgerRow {
  const value = budget.value;
  return {
    id: "transport-budget",
    label: "Your NDIS transport budget",
    explanation: value
      ? `${new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" }).format(value.remainingAUD)} left of ${new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" }).format(value.allocatedAUD)}. ${budget.note}`
      : `${budget.note} Your plan or your plan manager can tell you.`,
    known: value !== null,
    met: "not_applicable",
    evidence: budget.state,
    sources: [SOURCE_WORDS.ndia],
  };
}

function providerRow(
  providers: LedgerInputs["providers"],
): AvailabilityLedgerRow {
  const total = providers.value?.total ?? 0;
  return {
    id: "ndis-providers",
    label: "NDIS-listed transport providers within 15 km",
    explanation:
      providers.value === null
        ? providers.note
        : total > 0
          ? `${providers.value.totalIsMinimum ? "At least " : ""}${total} ${total === 1 ? "outlet" : "outlets"} listed. ${providers.note}`
          : `None listed within 15 km. ${providers.note}`,
    known: providers.value !== null,
    met: providers.value === null ? "unknown" : total > 0 ? "yes" : "no",
    evidence: providers.state,
    sources: [SOURCE_WORDS.finder],
  };
}

export function buildParticipantLedger(
  inputs: LedgerInputs,
): AvailabilityLedgerRow[] {
  const rows: Array<AvailabilityLedgerRow | null> = [
    inputs.destinationKind === "place"
      ? accessibleBayRow(inputs.venue, inputs.arriveAt)
      : null,
    dropOffRow(inputs.venue),
    carParkRow(inputs.carParks, inputs.arriveAt),
    vehicleRow(inputs.vehicles, inputs.needsWheelchairVehicle),
    providerRow(inputs.providers),
    priceRow(inputs.priceLimits),
    budgetRow(inputs.budget),
  ];
  return rows.filter((row): row is AvailabilityLedgerRow => row !== null);
}

export type LedgerSummary = {
  known: number;
  met: number;
  unknown: number;
  total: number;
};

export function summariseLedger(rows: AvailabilityLedgerRow[]): LedgerSummary {
  return {
    total: rows.length,
    known: rows.filter((row) => row.known).length,
    met: rows.filter((row) => row.met === "yes").length,
    unknown: rows.filter((row) => !row.known).length,
  };
}
