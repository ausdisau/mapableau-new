/**
 * Aggregated transport demand for providers — never personal.
 *
 * Counts trip requests already in MapAble by destination suburb, time of day
 * (Sydney) and broad equipment need. No participant id, address, note or
 * exact time leaves this module, and any cell under k (5 by default, never
 * lower) is suppressed, matching Support Demand Intelligence.
 */
import { transportAvailabilityConfig } from "@/lib/config/transport-availability";
import { prisma } from "@/lib/prisma";
import { parseMobilityRequirements } from "@/lib/transport/mobility-schema";

import {
  NEED_BAND_WORDS,
  TIME_BAND_WORDS,
  timeBandForHour,
  type NeedBand,
  type TimeBand,
} from "./demand-words";
import { sydneyHour } from "./sydney-clock";

export {
  NEED_BAND_WORDS,
  TIME_BAND_WORDS,
  timeBandForHour,
  type NeedBand,
  type TimeBand,
};

export type DemandCell = {
  suburb: string;
  timeBand: TimeBand;
  need: NeedBand;
  count: number;
  suppressed: false;
};

export type DemandSignal = {
  /** Only groups of k or more. */
  cells: DemandCell[];
  k: number;
  windowDays: number;
  suppressedCells: number;
  note: string;
};

type DemandRow = {
  dropoffSuburb: string | null;
  scheduledStart: Date;
  mobilityRequirements: unknown;
};

function normaliseSuburb(raw: string | null): string | null {
  const cleaned = raw?.trim().replace(/\s+/g, " ");
  if (!cleaned) return null;
  return cleaned
    .toLowerCase()
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/** Pure aggregation with k-anonymity suppression. */
export function aggregateDemand(
  rows: DemandRow[],
  k: number,
): Omit<DemandSignal, "windowDays" | "note"> {
  const counts = new Map<
    string,
    { suburb: string; timeBand: TimeBand; need: NeedBand; count: number }
  >();
  for (const row of rows) {
    const suburb = normaliseSuburb(row.dropoffSuburb);
    if (!suburb) continue;
    const timeBand = timeBandForHour(sydneyHour(row.scheduledStart));
    const need: NeedBand = parseMobilityRequirements(row.mobilityRequirements)
      .requiresWheelchairAccessible
      ? "wheelchair_vehicle"
      : "other";
    const key = `${suburb}|${timeBand}|${need}`;
    const cell = counts.get(key) ?? { suburb, timeBand, need, count: 0 };
    cell.count += 1;
    counts.set(key, cell);
  }
  let suppressedCells = 0;
  const cells: DemandCell[] = [];
  for (const cell of counts.values()) {
    if (cell.count < k) {
      // Not even the suburb or time of a small group is returned: naming it
      // would say someone there asked for a trip.
      suppressedCells += 1;
      continue;
    }
    cells.push({ ...cell, suppressed: false });
  }
  cells.sort((a, b) => b.count - a.count || a.suburb.localeCompare(b.suburb));
  return { cells, k, suppressedCells };
}

/** Trip requests made in the last 28 days, aggregated and suppressed. */
export async function loadDemandSignal(
  now: Date = new Date(),
): Promise<DemandSignal> {
  const k = transportAvailabilityConfig.demandK;
  const windowDays = transportAvailabilityConfig.demandWindowDays;
  const since = new Date(now.getTime() - windowDays * 86_400_000);
  const rows = await prisma.transportTripRequest.findMany({
    where: { createdAt: { gte: since } },
    select: {
      dropoffSuburb: true,
      scheduledStart: true,
      mobilityRequirements: true,
    },
    take: 20_000,
  });
  const aggregate = aggregateDemand(rows, k);
  return {
    ...aggregate,
    windowDays,
    note: `Trip requests made on MapAble in the last ${windowDays} days, by destination suburb and time of day. Groups smaller than ${k} are hidden so nobody can be picked out.`,
  };
}
