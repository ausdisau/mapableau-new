/**
 * TfNSW Car Park API (Open Data Hub) — commuter car park occupancy.
 *
 * Endpoints, all behind the existing TfNSW client and `TFNSW_API_KEY`:
 *   GET /v1/carpark/full-list   every facility with occupancy (preferred)
 *   GET /v1/carpark             facility id → name map (fallback step 1)
 *   GET /v1/carpark?facility=N  one facility with occupancy (fallback step 2)
 *
 * Read what TfNSW publishes and no more:
 * - `spots` is the total, and "does not include motorcycle and disabled bay".
 *   This feed cannot say whether an accessible bay is free.
 * - `occupancy.total` is the most reliable occupied count. Free = spots − total.
 * - `MessageDate` is Sydney local time with no offset; use it, not `time`.
 * - Counts come from outsourced systems and can drift or reset, so MapAble
 *   always labels them as estimates.
 * - Numbers often arrive as strings ("190"); parse defensively.
 */
import { isTfnswCarParkAvailable } from "@/lib/config/transport-availability";
import { tfnswGetJson } from "@/lib/tfnsw/client";
import {
  tfnswNotConfiguredError,
  tfnswUpstreamError,
} from "@/lib/tfnsw/tfnsw-api-error";
import { isValidPoint } from "@/lib/transport/availability/geo";
import { sydneyWallClockToIso } from "@/lib/transport/availability/sydney-clock";

export type TfnswCarParkZone = {
  zoneId: string;
  zoneName: string;
  spots: number | null;
  occupied: number | null;
};

export type TfnswCarPark = {
  facilityId: string;
  facilityName: string;
  tfnswFacilityId: string | null;
  suburb: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  /** General spaces counted by TfNSW. Excludes accessible and motorcycle bays. */
  totalSpaces: number | null;
  /** `occupancy.total`. */
  occupiedSpaces: number | null;
  zones: TfnswCarParkZone[];
  /** `MessageDate` read as Sydney time, as ISO 8601. */
  observedAt: string | null;
};

/** Upper bound on per-facility calls when the full list is unavailable. */
export const CARPARK_FALLBACK_MAX_FACILITIES = 80;
const FALLBACK_CONCURRENCY = 4;

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function readNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function readString(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function readCoordinates(raw: UnknownRecord): {
  latitude: number | null;
  longitude: number | null;
} {
  const location = isRecord(raw.location) ? raw.location : {};
  const coordinates = isRecord(raw.coordinates) ? raw.coordinates : {};
  const nested = isRecord(location.coordinates) ? location.coordinates : {};
  const latitude =
    readNumber(location.latitude) ??
    readNumber(nested.lat) ??
    readNumber(coordinates.lat) ??
    readNumber(raw.latitude);
  const longitude =
    readNumber(location.longitude) ??
    readNumber(nested.lng) ??
    readNumber(coordinates.lng) ??
    readNumber(raw.longitude);
  const point = { latitude: latitude ?? NaN, longitude: longitude ?? NaN };
  return isValidPoint(point) ? point : { latitude: null, longitude: null };
}

function readZone(raw: unknown): TfnswCarParkZone | null {
  if (!isRecord(raw)) return null;
  const occupancy = isRecord(raw.occupancy) ? raw.occupancy : {};
  return {
    zoneId: readString(raw.zone_id) ?? "",
    zoneName: readString(raw.zone_name) ?? "Zone",
    spots: readNumber(raw.spots),
    occupied: readNumber(occupancy.total),
  };
}

/** Normalises one facility record. Returns null when it has no identity. */
export function parseTfnswCarPark(raw: unknown): TfnswCarPark | null {
  if (!isRecord(raw)) return null;
  const facilityId = readString(raw.facility_id) ?? readString(raw.ParkID);
  const facilityName = readString(raw.facility_name);
  if (!facilityId || !facilityName) return null;
  const location = isRecord(raw.location) ? raw.location : {};
  const occupancy = isRecord(raw.occupancy) ? raw.occupancy : {};
  const messageDate = readString(raw.MessageDate);
  return {
    facilityId,
    facilityName,
    tfnswFacilityId: readString(raw.tfnsw_facility_id),
    suburb: readString(location.suburb),
    address: readString(location.address),
    ...readCoordinates(raw),
    totalSpaces: readNumber(raw.spots),
    occupiedSpaces: readNumber(occupancy.total),
    zones: Array.isArray(raw.zones)
      ? raw.zones
          .map(readZone)
          .filter((zone): zone is TfnswCarParkZone => zone !== null)
      : [],
    observedAt: messageDate ? sydneyWallClockToIso(messageDate) : null,
  };
}

/** Accepts an array, `{ facilities: [...] }`, or an id-keyed object of records. */
export function parseTfnswCarParkList(raw: unknown): TfnswCarPark[] {
  let records: unknown[] = [];
  if (Array.isArray(raw)) records = raw;
  else if (isRecord(raw) && Array.isArray(raw.facilities))
    records = raw.facilities;
  else if (isRecord(raw)) records = Object.values(raw).filter(isRecord);
  const seen = new Set<string>();
  const parks: TfnswCarPark[] = [];
  for (const record of records) {
    const park = parseTfnswCarPark(record);
    if (!park || seen.has(park.facilityId)) continue;
    seen.add(park.facilityId);
    parks.push(park);
  }
  return parks;
}

/** `/v1/carpark` without a facility: `{ "1": "Tallawong Station Car Park", … }`. */
export function parseTfnswFacilityIndex(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((entry) =>
        isRecord(entry) ? readString(entry.facility_id) : readString(entry),
      )
      .filter((id): id is string => !!id);
  }
  if (!isRecord(raw)) return [];
  return Object.entries(raw)
    .filter(([key, value]) => /^\d+$/.test(key) && typeof value === "string")
    .map(([key]) => key);
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await run(items[index]!);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  return results;
}

export type TfnswCarParkFeed = {
  parks: TfnswCarPark[];
  /**
   * Facilities TfNSW listed but MapAble couldn't read this time. When this is
   * more than zero, "no car park nearby" can't be said: the missing one might
   * be the nearby one.
   */
  missingFacilities: number;
};

/**
 * Every commuter car park TfNSW publishes, with occupancy.
 * Tries the consolidated list first; falls back to the index plus bounded,
 * cached per-facility reads. Throws when the feed is switched off, and when
 * nothing at all could be read, so an outage never looks like an empty map.
 */
export async function listTfnswCarParks(): Promise<TfnswCarParkFeed> {
  if (!isTfnswCarParkAvailable()) throw tfnswNotConfiguredError();

  try {
    const full = parseTfnswCarParkList(
      await tfnswGetJson<unknown>({ path: "/v1/carpark/full-list" }),
    );
    if (full.length > 0) return { parks: full, missingFacilities: 0 };
  } catch {
    // Fall through to the per-facility path; the full list is newer.
  }

  const ids = parseTfnswFacilityIndex(
    await tfnswGetJson<unknown>({ path: "/v1/carpark" }),
  ).slice(0, CARPARK_FALLBACK_MAX_FACILITIES);
  const results = await mapWithConcurrency(
    ids,
    FALLBACK_CONCURRENCY,
    async (facility) => {
      try {
        return parseTfnswCarPark(
          await tfnswGetJson<unknown>({
            path: "/v1/carpark",
            query: { facility },
          }),
        );
      } catch {
        return null;
      }
    },
  );
  const parks = results.filter((park): park is TfnswCarPark => park !== null);
  if (parks.length === 0) {
    throw tfnswUpstreamError(502, "TfNSW returned no readable car parks.");
  }
  return { parks, missingFacilities: ids.length - parks.length };
}
