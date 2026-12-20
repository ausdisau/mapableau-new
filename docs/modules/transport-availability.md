# Parking and transport availability

**Status:** `internal_alpha`, flags off. Freeze waiver **W-TA-0** is proposed in the pull request that adds this module (see `docs/remediation/FEATURE_FREEZE.md`).

One tool, two sides:

- **Participants** (`/transport/availability`) choose a place and an arrival time, and see what is known about getting there: accessible parking at the venue, live commuter car parks nearby, vehicles providers say are free, NDIS transport price limits, NDIS-listed transport providers nearby, and their NDIS transport budget. Each row says how far to trust it, in the same Known / Met / Evidence ledger as the care check.
- **Providers** (`/transport/availability/provider`) publish when their vehicles are free or out of service, publish accessible parking for venues they own, see aggregated demand, and see what MapAble can say about their NDIS standing for transport.

Nothing here books, holds or assigns a vehicle, a driver or a bay. A participant who wants a trip still uses **Request a trip**, and a provider still quotes.

## Sources and what each can claim

| Row                                | Source                                                                         | Evidence state                                                   | Freshness                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Accessible bay at the venue        | Venue owner, via the Access Graph observation service (`venue_reported`)       | Said, not checked; conflict if disputed                          | "Free now" 2 hours, and only used near the arrival time; bay count 180 days |
| Accessible drop-off point          | Venue owner (concept `transport.accessible_dropoff`)                           | Said, not checked                                                | 180 days                                                                    |
| Commuter car parks, right now      | TfNSW Car Park API                                                             | Confirmed while fresh; always labelled an estimate               | 15 minutes                                                                  |
| Vehicle declared free              | `TransportVehicleAvailability` windows published by providers                  | Said, not checked                                                | Window covers the whole trip (default 60 minutes)                           |
| NDIS transport price limits        | Imported NDIS support catalogue (category 02, registration group 0108)         | Confirmed from an applied catalogue version                      | 30 days (`pricing_schedule`)                                                |
| NDIS-listed providers within 15 km | NDIA Provider Finder list (`ProviderOutletRegistry`, group "travel/transport") | Confirmed listing; says nothing about quality or capacity        | 30 days from import                                                         |
| NDIS transport budget              | NDIA, through the NDIS evidence SDK                                            | Unknown: no approved NDIA access (ADR-002) and no stored consent | 1 day (`ndia_budget`)                                                       |

### What the TfNSW Car Park API can't say

TfNSW's `spots` total "does not include motorcycle and disabled bay". MapAble therefore never says whether an accessible bay is free from this feed: that row is always unknown, and the page says why. Counts come from counters that can drift or reset, so every number carries a "~" and the word "estimate", and readings older than 15 minutes are shown as out of date. A live count is about now; when the arrival is later, the row says so.

The TfNSW On-Street Parking API (Campbelltown bay sensors) is being decommissioned, so it is not used.

## Page layout

**Participants: answers first.** A result opens with the trip (place, arrival time, a link back to change either), an index of the page, and **At a glance**: four cards, each one plain sentence with its availability state and evidence state, and a link to the detail (`lib/transport/availability/at-a-glance.ts`).

| Card                                  | Answer comes from                                | Never says                                                  |
| ------------------------------------- | ------------------------------------------------ | ----------------------------------------------------------- |
| An accessible bay at the venue        | The venue's update, as in the ledger row         | Available without a "free now" update near the arrival time |
| General spaces at a commuter car park | The nearest fresh TfNSW reading                  | Anything about accessible bays, or the count at arrival     |
| A (wheelchair-accessible) vehicle     | Provider windows covering the arrival time       | Occupied: no declaration is not a reading that none is free |
| An accessible drop-off point          | The venue's update; a listed point nearby if not | —                                                           |

Then car parks, vehicles and providers, the map and list, the full ledger, price limits and what to do next. The cards add no fact the ledger doesn't hold.

**Providers: the operations desk.** The provider page opens with **Today at a glance** (`lib/transport/availability/operations-desk.ts`): vehicles in use, free and out-of-service windows over the next 7 days, and venues, then **Needs attention**. That list flags an active vehicle with no free window in the next 7 days, a vehicle marked wheelchair accessible with no ramp, lift or hoist, a free-bay update older than 2 hours, disputed venue parking, a venue with no bay count, and a missing Provider Finder listing for transport. Each links to the section that fixes it. Nothing changes by itself, and it reads nothing about any participant. Sections follow in operating order: vehicles, venue parking, demand, then NDIS standing.

## Map and list around the destination

Each check also returns `map`: what is around the destination, as layers, for a drawn map and a list with the same entries (`lib/transport/availability/map-model.ts`, `components/transport/availability/TransportMap.tsx`).

| Layer                       | Source                                                                          | Availability shown                                                                       |
| --------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Where you're going          | The chosen venue or car park                                                    | —                                                                                        |
| Accessible parking          | The venue's own update; published Access Graph places with `accessible_parking` | Venue: from a "free now" update near the arrival time. Listed places: always Unknown     |
| Live car parks              | TfNSW Car Park API (up to 8 within 3 km)                                        | Available, Limited availability, Occupied, Stale information or Unknown (general spaces) |
| Drop-off and pick-up points | Venue update; Access Graph `accessible_dropoff` or `accessible_pickup_point`    | —                                                                                        |
| Accessible toilets          | Access Graph `accessible_toilet`, `changing_places` or `public_toilet`          | — (a public toilet with no accessibility listed has evidence "No evidence")              |
| Step-free entrances         | Access Graph `step_free_entry`                                                  | —                                                                                        |
| Distance rings              | 200, 400 and 800 m, straight line                                               | —                                                                                        |

Availability uses eight states (`lib/transport/availability/availability-states.ts`): Available, Limited availability, Occupied, Temporarily unavailable, Out of service, Awaiting verification, Stale information and Unknown. Each is shown beside its evidence state, never instead of it. Missing information is Unknown, never Available.

- **Drawn here, no tiles.** The map is SVG drawn from this data: no map tiles, no third-party service, no device location. A street-map renderer (the in-repo MapLibre component) is listed in `map-renderers.ts` but off, because it would load tiles from a third party and need the destination's coordinates in the browser. Switching it on needs the owner's approval.
- **Metres, not coordinates.** Positions leave the server as metres east and north of the destination, rounded to 10 m. Only public places are mapped. Transport providers are listed, not mapped, because some list a home address.
- **The list is the equivalent.** Everything on the map is in the list, with distance, availability, evidence, source and reading time. The list can be searched, ordered nearest first or A to Z, and filtered by the same layer switches. "Show on map" centres the map on an entry. Zoom and move are buttons; each change is announced.
- **Absence is explained.** The map says what isn't on it and why: vehicles (MapAble doesn't track where they are), providers, barriers and lift outages (no source yet), and any source that was off or couldn't be read.
- Nearby places are read from published Access Graph places within 1.5 km (`nearby-access.ts`), at most 200 rows, and the map says when that bound may have cut some off. If the Access Graph can't be read, the rest of the check still returns.

## Privacy

Provider demand counts trip requests made on MapAble in the last 28 days by destination suburb, Sydney time band and broad need (wheelchair-accessible vehicle or other). No participant id, address, note or exact time leaves `lib/transport/availability/demand.ts`. Groups smaller than k (5, and never lower even if `MAPABLE_TRANSPORT_DEMAND_K` is set lower) are not returned at all; the page says only how many groups are hidden.

Vehicle registration numbers are shown to the provider's own staff only. Participants see a vehicle count per provider.

## Who can do what

| Action                              | Who                                                                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Check a place and time              | Signed-in users with `transport:read:self` or `transport:manage:self`                                   |
| See vehicle windows and demand      | Staff of a transport organisation (`transport:read:org` and organisation membership)                    |
| Publish or withdraw vehicle windows | `transport:manage:org` (or `transport:manage:any`) for vehicles in their own organisation               |
| Publish venue parking               | The venue profile owner, or a user whose venue claim is `approved`. Checked in the service, not by role |

## API

All routes return 404 while `MAPABLE_TRANSPORT_AVAILABILITY_ENABLED` is off, before any session read.

- `GET /api/transport/availability?placeId=…|facilityId=…&arriveAt=ISO&wheelchairVehicle=0|1`
- `GET /api/transport/availability/destinations?q=…`
- `GET|POST|DELETE /api/transport/availability/vehicles`
- `POST /api/transport/availability/venue-parking`
- `GET /api/transport/availability/demand`

## Switching it on

1. Get a free API key from the [TfNSW Open Data Hub](https://opendata.transport.nsw.gov.au/) and subscribe it to the Car Park API.
2. In the Vercel project settings, add it as `TFNSW_API_KEY` (server-side; it is never sent to the browser). The same key serves Live Traffic and the Trip Planner.
3. Set `TFNSW_CARPARK_ENABLED=true` for live car parks, and `MAPABLE_TRANSPORT_AVAILABILITY_ENABLED=true` for the pages and APIs.
4. Venue parking publishing also needs `MAPABLE_ACCESS_INFRASTRUCTURE_ENABLED=true` and `MAPABLE_ACCESS_GRAPH_ENABLED=true`, because it writes through the Access Graph observation service.
5. Redeploy.

The client tries `GET /v1/carpark/full-list` first and falls back to `GET /v1/carpark` plus at most 80 per-facility reads, four at a time, all cached for `TFNSW_CACHE_TTL_SECONDS` (default 120).

## Known gaps

- Destinations are MapAble venues with a location and TfNSW car parks; there is no address geocoding yet.
- What a participant chose here is not carried into **Request a trip** yet.
- The NDIS Commission register has no API, so provider registration is shown as "said, not checked" plus a link to search it.
- Council accessible-bay datasets (locations only, no live status) are not loaded yet.
- The map has no streets or paths, so distances are straight lines, not walking routes. There is no source of lift outages, closures or barriers yet.
