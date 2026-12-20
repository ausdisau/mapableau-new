/**
 * Provider-published vehicle availability.
 *
 * Uses the existing `TransportVehicleAvailability` windows (no new booking
 * model). A provider declares when a vehicle is free or out of service; a
 * participant sees how many suitable vehicles providers have declared free
 * around their time. Seeing a window books nothing and assigns nobody: the
 * participant still requests a trip and the provider still quotes.
 */
import { prisma } from "@/lib/prisma";
import type { MobilityRequirements } from "@/lib/transport/mobility-schema";

import type { AvailabilityFact } from "./types";

export const MAX_WINDOW_HOURS = 24;
export const MAX_DAYS_AHEAD = 60;
/** A window must cover this long after the participant's time to count. */
export const DEFAULT_TRIP_MINUTES = 60;

export class VehicleAvailabilityError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "VehicleAvailabilityError";
  }
}

export type VehicleFeatureSummary = {
  wheelchairAccessible: boolean;
  ramp: boolean;
  lift: boolean;
  hoist: boolean;
};

type FeatureRow = {
  wheelchairAccessible: boolean;
  rampAvailable: boolean;
  liftAvailable: boolean;
  hoistAvailable: boolean;
};

export function summariseFeatures(rows: FeatureRow[]): VehicleFeatureSummary {
  return {
    wheelchairAccessible: rows.some((row) => row.wheelchairAccessible),
    ramp: rows.some((row) => row.rampAvailable),
    lift: rows.some((row) => row.liftAvailable),
    hoist: rows.some((row) => row.hoistAvailable),
  };
}

/** Pure: does this vehicle meet the trip's equipment needs? Unstated needs pass. */
export function vehicleMeetsNeeds(
  features: VehicleFeatureSummary,
  needs: MobilityRequirements,
): boolean {
  if (needs.requiresWheelchairAccessible && !features.wheelchairAccessible)
    return false;
  if (needs.requiresRamp && !features.ramp) return false;
  if (needs.requiresLift && !features.lift) return false;
  if (needs.requiresHoist && !features.hoist) return false;
  return true;
}

export type WindowInput = {
  vehicleId: string;
  startAt: string;
  endAt: string;
  available: boolean;
};

/** Pure validation; returns a plain-language problem or null. */
export function validateWindow(input: WindowInput, now: Date): string | null {
  const start = Date.parse(input.startAt);
  const end = Date.parse(input.endAt);
  if (!input.vehicleId?.trim()) return "Choose a vehicle.";
  if (!Number.isFinite(start) || !Number.isFinite(end))
    return "Enter a start and end time.";
  if (end <= start) return "The end time must be after the start time.";
  if (end - start > MAX_WINDOW_HOURS * 3_600_000)
    return "A window can be at most 24 hours. Add another for the next day.";
  if (end <= now.getTime()) return "That window has already ended.";
  if (start - now.getTime() > MAX_DAYS_AHEAD * 86_400_000)
    return "Windows can be published up to 60 days ahead.";
  return null;
}

async function requireOrgVehicle(organisationId: string, vehicleId: string) {
  const vehicle = await prisma.transportVehicle.findFirst({
    where: { id: vehicleId, organisationId },
    select: { id: true, active: true, displayName: true },
  });
  if (!vehicle)
    throw new VehicleAvailabilityError(
      "That vehicle isn't in your organisation.",
      404,
    );
  if (!vehicle.active)
    throw new VehicleAvailabilityError("That vehicle is marked inactive.", 409);
  return vehicle;
}

/** Vehicles in the organisation with their features and next 14 days of windows. */
export async function listOrganisationVehicles(
  organisationId: string,
  now: Date = new Date(),
) {
  const horizon = new Date(now.getTime() + 14 * 86_400_000);
  const vehicles = await prisma.transportVehicle.findMany({
    where: { organisationId },
    orderBy: { displayName: "asc" },
    take: 200,
    select: {
      id: true,
      displayName: true,
      registrationNumber: true,
      active: true,
      features: {
        select: {
          wheelchairAccessible: true,
          rampAvailable: true,
          liftAvailable: true,
          hoistAvailable: true,
        },
      },
      availability: {
        where: { endAt: { gt: now }, startAt: { lt: horizon } },
        orderBy: { startAt: "asc" },
        select: { id: true, startAt: true, endAt: true, available: true },
      },
    },
  });
  return vehicles.map((vehicle) => ({
    id: vehicle.id,
    displayName: vehicle.displayName,
    registrationNumber: vehicle.registrationNumber,
    active: vehicle.active,
    features: summariseFeatures(vehicle.features),
    windows: vehicle.availability.map((window) => ({
      id: window.id,
      startAt: window.startAt.toISOString(),
      endAt: window.endAt.toISOString(),
      available: window.available,
    })),
  }));
}

export async function publishVehicleWindow(
  organisationId: string,
  input: WindowInput,
  now: Date = new Date(),
) {
  const problem = validateWindow(input, now);
  if (problem) throw new VehicleAvailabilityError(problem, 400);
  await requireOrgVehicle(organisationId, input.vehicleId);

  const startAt = new Date(input.startAt);
  const endAt = new Date(input.endAt);
  const overlap = await prisma.transportVehicleAvailability.findFirst({
    where: {
      vehicleId: input.vehicleId,
      startAt: { lt: endAt },
      endAt: { gt: startAt },
    },
    select: { id: true },
  });
  if (overlap) {
    throw new VehicleAvailabilityError(
      "This vehicle already has a window that overlaps. Withdraw it first, then publish the new one.",
      409,
    );
  }
  const created = await prisma.transportVehicleAvailability.create({
    data: {
      vehicleId: input.vehicleId,
      startAt,
      endAt,
      available: input.available,
    },
    select: { id: true, startAt: true, endAt: true, available: true },
  });
  return {
    id: created.id,
    startAt: created.startAt.toISOString(),
    endAt: created.endAt.toISOString(),
    available: created.available,
  };
}

export async function withdrawVehicleWindow(
  organisationId: string,
  windowId: string,
) {
  const { count } = await prisma.transportVehicleAvailability.deleteMany({
    where: { id: windowId, vehicle: { organisationId } },
  });
  if (count === 0)
    throw new VehicleAvailabilityError(
      "That window isn't in your organisation.",
      404,
    );
}

export type DeclaredVehicleOffer = {
  organisationId: string;
  organisationName: string;
  vehicleCount: number;
};

type CandidateWindow = {
  vehicleId: string;
  available: boolean;
  startAt: Date;
  endAt: Date;
  vehicle: {
    active: boolean;
    organisationId: string;
    organisation: { name: string; status: string };
    features: FeatureRow[];
  };
};

/**
 * Pure: vehicles with a "free" window covering the whole trip, no overlapping
 * "out of service" window, and the equipment the participant needs —
 * grouped by provider.
 */
export function groupDeclaredVehicles(
  windows: CandidateWindow[],
  tripStart: Date,
  tripEnd: Date,
  needs: MobilityRequirements,
): DeclaredVehicleOffer[] {
  const blocked = new Set(
    windows
      .filter((w) => !w.available && w.startAt < tripEnd && w.endAt > tripStart)
      .map((w) => w.vehicleId),
  );
  const byOrg = new Map<string, { name: string; vehicles: Set<string> }>();
  for (const window of windows) {
    if (!window.available || blocked.has(window.vehicleId)) continue;
    if (window.startAt > tripStart || window.endAt < tripEnd) continue;
    if (
      !window.vehicle.active ||
      window.vehicle.organisation.status !== "active"
    )
      continue;
    if (!vehicleMeetsNeeds(summariseFeatures(window.vehicle.features), needs))
      continue;
    const entry = byOrg.get(window.vehicle.organisationId) ?? {
      name: window.vehicle.organisation.name,
      vehicles: new Set<string>(),
    };
    entry.vehicles.add(window.vehicleId);
    byOrg.set(window.vehicle.organisationId, entry);
  }
  return [...byOrg.entries()]
    .map(([organisationId, entry]) => ({
      organisationId,
      organisationName: entry.name,
      vehicleCount: entry.vehicles.size,
    }))
    .sort(
      (a, b) =>
        b.vehicleCount - a.vehicleCount ||
        a.organisationName.localeCompare(b.organisationName),
    );
}

export async function findDeclaredVehicles(
  tripStart: Date,
  needs: MobilityRequirements,
  tripMinutes: number = DEFAULT_TRIP_MINUTES,
): Promise<AvailabilityFact<DeclaredVehicleOffer[]>> {
  const tripEnd = new Date(tripStart.getTime() + tripMinutes * 60_000);
  const windows = await prisma.transportVehicleAvailability.findMany({
    where: { startAt: { lt: tripEnd }, endAt: { gt: tripStart } },
    take: 2000,
    select: {
      vehicleId: true,
      available: true,
      startAt: true,
      endAt: true,
      vehicle: {
        select: {
          active: true,
          organisationId: true,
          organisation: { select: { name: true, status: true } },
          features: {
            select: {
              wheelchairAccessible: true,
              rampAvailable: true,
              liftAvailable: true,
              hoistAvailable: true,
            },
          },
        },
      },
    },
  });
  const offers = groupDeclaredVehicles(windows, tripStart, tripEnd, needs);
  return {
    source: "provider_declared",
    value: offers,
    // An empty list is still evidence: providers have declared nothing suitable.
    state: windows.length > 0 ? "declared" : "unknown",
    observedAt: null,
    note:
      windows.length > 0
        ? "Declared by transport providers on MapAble. Nothing is held until a provider accepts your request."
        : "No provider on MapAble has published vehicle windows for this time.",
  };
}
