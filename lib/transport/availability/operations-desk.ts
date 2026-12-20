/**
 * Pure and browser-safe: the provider's overview, worked out from what the
 * workspace already loaded. It reads only the provider's own vehicles and
 * venues and the aggregated demand they can already see; nothing about any
 * participant. Alerts point at what participants will see, so the provider
 * can fix it; none changes anything by itself.
 */
import type { ProviderWorkspace } from "./provider-workspace";
import { BAYS_FREE_NOW_MAX_AGE_MS } from "./venue-freshness";

export type DeskSection = "vehicles" | "venues" | "demand" | "standing";

export type DeskAlert = {
  id: string;
  title: string;
  detail: string;
  section: DeskSection;
};

export type DeskSummary = {
  activeVehicles: number;
  wheelchairVehicles: number;
  /** Free windows that overlap the next 7 days. */
  freeWindowsAhead: number;
  /** Out-of-service windows that overlap the next 7 days. */
  outOfServiceAhead: number;
  venues: number;
  demandGroups: number;
  hiddenDemandGroups: number;
};

export const DESK_LOOKAHEAD_MS = 7 * 86_400_000;

type Vehicle = NonNullable<ProviderWorkspace["operator"]>["vehicles"][number];

function overlapsAhead(
  window: { startAt: string; endAt: string },
  now: Date,
): boolean {
  const start = Date.parse(window.startAt);
  const end = Date.parse(window.endAt);
  return (
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    end > now.getTime() &&
    start < now.getTime() + DESK_LOOKAHEAD_MS
  );
}

function vehicleAlerts(vehicle: Vehicle, now: Date): DeskAlert[] {
  if (!vehicle.active) return [];
  const alerts: DeskAlert[] = [];
  const freeAhead = vehicle.windows.some(
    (window) => window.available && overlapsAhead(window, now),
  );
  if (!freeAhead) {
    alerts.push({
      id: `no-window-${vehicle.id}`,
      title: `No free time published for ${vehicle.displayName} in the next 7 days`,
      detail:
        "Participants won't see it as free. Publish a window when it can take trips.",
      section: "vehicles",
    });
  }
  const { wheelchairAccessible, ramp, lift, hoist } = vehicle.features;
  if (wheelchairAccessible && !ramp && !lift && !hoist) {
    alerts.push({
      id: `no-boarding-${vehicle.id}`,
      title: `${vehicle.displayName} is marked wheelchair accessible, with no ramp, lift or hoist listed`,
      detail:
        "Participants can't tell how they would board. Check the vehicle's access features.",
      section: "vehicles",
    });
  }
  return alerts;
}

function venueAlerts(
  venue: ProviderWorkspace["venues"][number],
  now: Date,
): DeskAlert[] {
  const { baysTotal, baysFreeNow } = venue.facts;
  const alerts: DeskAlert[] = [];
  if (baysTotal.state === "conflict" || baysFreeNow.state === "conflict") {
    alerts.push({
      id: `conflict-${venue.id}`,
      title: `Reports about parking at ${venue.name} disagree`,
      detail:
        'Participants see "Awaiting verification". Publish what is true now.',
      section: "venues",
    });
  }
  if (baysTotal.value === null) {
    alerts.push({
      id: `no-bays-${venue.id}`,
      title: `${venue.name} hasn't published its accessible bays`,
      detail:
        "Participants are told to ask the venue. Publishing the number of bays helps them plan.",
      section: "venues",
    });
    return alerts;
  }
  if (baysTotal.value > 0 && baysFreeNow.value !== null) {
    const observed = baysFreeNow.observedAt
      ? Date.parse(baysFreeNow.observedAt)
      : NaN;
    const old =
      baysFreeNow.state === "stale" ||
      !Number.isFinite(observed) ||
      now.getTime() - observed > BAYS_FREE_NOW_MAX_AGE_MS;
    if (old) {
      alerts.push({
        id: `stale-free-${venue.id}`,
        title: `The free-bay update for ${venue.name} is out of date`,
        detail:
          "It's older than 2 hours, so participants don't rely on it. Publish a new count when you can.",
        section: "venues",
      });
    }
  }
  return alerts;
}

export function buildOperationsDesk(
  workspace: ProviderWorkspace,
  now: Date,
): { summary: DeskSummary; alerts: DeskAlert[] } {
  const operator = workspace.operator;
  const vehicles = operator?.vehicles ?? [];
  const active = vehicles.filter((vehicle) => vehicle.active);
  const windowsAhead = active.flatMap((vehicle) =>
    vehicle.windows.filter((window) => overlapsAhead(window, now)),
  );
  const summary: DeskSummary = {
    activeVehicles: active.length,
    wheelchairVehicles: active.filter(
      (vehicle) => vehicle.features.wheelchairAccessible,
    ).length,
    freeWindowsAhead: windowsAhead.filter((window) => window.available).length,
    outOfServiceAhead: windowsAhead.filter((window) => !window.available)
      .length,
    venues: workspace.venues.length,
    demandGroups: operator?.demand.cells.length ?? 0,
    hiddenDemandGroups: operator?.demand.suppressedCells ?? 0,
  };

  const alerts: DeskAlert[] = [
    ...active.flatMap((vehicle) => vehicleAlerts(vehicle, now)),
    ...workspace.venues.flatMap((venue) => venueAlerts(venue, now)),
  ];
  const finder = operator?.standingRows.find(
    (row) => row.id === "provider-finder",
  );
  if (finder?.met === "no") {
    alerts.push({
      id: "provider-finder",
      title:
        "You're not listed for travel and transport in the NDIA Provider Finder",
      detail:
        "Participants who check the Provider Finder won't find you for transport. MapAble can't change that list.",
      section: "standing",
    });
  }
  return { summary, alerts };
}
