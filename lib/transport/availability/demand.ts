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
  /** Only groups with requests from at least k different people. */
  cells: DemandCell[];
  k: number;
  windowDays: number;
  suppressedCells: number;
  /** True when the read stopped at the safety bound, so counts are minimums. */
  partial: boolean;
  note: string;
};

type DemandRow = {
  /** Used only to count distinct people inside this module; never returned. */
  participantId: string;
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

/**
 * Pure aggregation with k-anonymity suppression. A group is shown only when
 * at least k different people made requests in it: five requests from one
 * person would otherwise reveal that person's destination, time and need.
 */
export function aggregateDemand(
  rows: DemandRow[],
  k: number,
): Omit<DemandSignal, "windowDays" | "note" | "partial"> {
  const groups = new Map<
    string,
    {
      suburb: string;
      timeBand: TimeBand;
      need: NeedBand;
      count: number;
      people: Set<string>;
    }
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
    const group = groups.get(key) ?? {
      suburb,
      timeBand,
      need,
      count: 0,
      people: new Set<string>(),
    };
    group.count += 1;
    group.people.add(row.participantId);
    groups.set(key, group);
  }
  let suppressedCells = 0;
  const cells: DemandCell[] = [];
  for (const group of groups.values()) {
    if (group.people.size < k) {
      // Not even the suburb or time of a small group is returned: naming it
      // would say someone there asked for a trip.
      suppressedCells += 1;
      continue;
    }
    cells.push({
      suburb: group.suburb,
      timeBand: group.timeBand,
      need: group.need,
      count: group.count,
      suppressed: false,
    });
  }
  cells.sort((a, b) => b.count - a.count || a.suburb.localeCompare(b.suburb));
  return { cells, k, suppressedCells };
}

const PAGE_SIZE = 5_000;
/** Safety bound on rows read per request. */
export const DEMAND_MAX_ROWS = 200_000;

/** Trip requests made in the last 28 days, aggregated and suppressed. */
export async function loadDemandSignal(
  now: Date = new Date(),
): Promise<DemandSignal> {
  const k = transportAvailabilityConfig.demandK;
  const windowDays = transportAvailabilityConfig.demandWindowDays;
  const since = new Date(now.getTime() - windowDays * 86_400_000);

  const rows: DemandRow[] = [];
  let cursor: string | undefined;
  let partial = false;
  for (;;) {
    const page = await prisma.transportTripRequest.findMany({
      where: { createdAt: { gte: since } },
      orderBy: { id: "asc" },
      take: PAGE_SIZE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        participantId: true,
        dropoffSuburb: true,
        scheduledStart: true,
        mobilityRequirements: true,
      },
    });
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
    if (rows.length >= DEMAND_MAX_ROWS) {
      partial = true;
      break;
    }
    cursor = page[page.length - 1]!.id;
  }

  const aggregate = aggregateDemand(rows, k);
  return {
    ...aggregate,
    windowDays,
    partial,
    note:
      `Trip requests made on MapAble in the last ${windowDays} days, by destination suburb and time of day. ` +
      `A group is shown only when at least ${k} different people made requests in it, so nobody can be picked out.` +
      (partial
        ? " There were too many requests to read in full, so these counts are minimums."
        : ""),
  };
}
