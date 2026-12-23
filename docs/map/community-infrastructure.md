# Community infrastructure layer

**Review date:** 29 November 2026, Australia/Sydney.

**Status:** Implemented, not independently verified in production.

**Scope:** Public, read-only OpenStreetMap facility discovery for bounded Western Sydney study windows, with NSW council boundary associations, independent ABS LGA 2021 statistical geography, regional lookup links and official council references. Demographic observations remain unimported.

## Problem and participant outcome

A location pin or an “accessible” label cannot explain whether a participant can use a parking space, reach a toilet or enter a public space. The useful information includes the source, relevant access conditions, what remains unknown and when any check occurred.

This slice adds source-reported parking, toilets and public spaces to MapAble through one GeoJSON contract and a Leaflet/list interface. Participants can inspect reported attributes without providing a disability profile or location history. The layer supports discovery and investigation; it does not establish a continuous accessible journey, available bay or working equipment.

## Current implementation evidence

The implementation is present in the paths below. Import counts, successful commands, browser results, commit identity and deployment evidence must be recorded in the accompanying change report. This overview does not substitute a planned check for an executed check.

| Capability             | Evidence path                                               | Boundary                                                                                                          |
| ---------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Public page            | `app/accessibility-map/community/page.tsx`                  | Linked from `/accessibility-map`; list-first participant interface.                                               |
| GeoJSON read API       | `app/api/access/community-infrastructure/route.ts`          | Reads the packaged snapshot; no database or upstream source call.                                                 |
| Source normalization   | `lib/access/community-infrastructure/normalise.ts`          | Deterministic OSM-to-GAIS projection with source-specific extensions.                                             |
| Query and filtering    | `lib/access/community-infrastructure/service.ts`            | Bounded, allowlisted filters over one selected study window.                                                      |
| Manual refresh         | `scripts/refresh-community-infrastructure.ts`               | Fixed Overpass source; no OSM edits, scheduled job or participant records.                                        |
| Dataset                | `data/community-infrastructure/osm-snapshot.json`           | Reviewed source snapshot, with per-area retrieval and OSM base timestamps.                                        |
| Council linkage        | `lib/access/community-infrastructure/council-geometry.ts`   | Maintainer-time point-in-polygon match to a checked NSW boundary extract; no ownership inference.                 |
| Statistical geography  | `lib/access/community-infrastructure/atlas-geometry.ts`     | Independent maintainer-time display-point match to a checked ABS LGA 2021 extract; no council-name crosswalk.     |
| Association attachment | `lib/access/community-infrastructure/atlas-associations.ts` | Module-load compatibility guards and immutable sidecar attachment; embedded associations take precedence.         |
| Regional context       | `lib/access/community-infrastructure/atlas-context.ts`      | Whole-window counts and ABS region links, separate from filtered result counts and demographic data.              |
| Council references     | `data/community-infrastructure/council-references.json`     | Official reference links and boundary provenance, separate from facility-data import rights.                      |
| Interface              | `components/accessibility-map/community/`                   | Optional Leaflet map, equivalent list, evidence details and export.                                               |
| Focused tests          | `tests/community-infrastructure*.test.*`                    | Source semantics, API limits and participant-interface behaviour.                                                 |
| Browser acceptance     | `tests/a11y/community-infrastructure.spec.ts`               | Actual community route, narrow-layout reflow, keyboard operation, source disclosures and automated axe scenarios. |

The facility records are OSM-derived and carry ODbL 1.0 attribution. Council associations use a separate NSW Spatial Services boundary extract under CC BY 4.0; statistical associations use an ABS LGA 2021 extract under CC BY 4.0. Each publisher's attribution is retained. These source licences are separate from the application source-code licence and do not establish reuse rights for council facility pages. See the [dataset README](../../data/community-infrastructure/README.md) and [OpenStreetMap copyright information](https://www.openstreetmap.org/copyright).

### Task-session tool roles

| Tool                  | Completed role in this task                                                                          | Evidentiary boundary                                                                     |
| --------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| AnyWhereMap           | Displayed a proposed Western Sydney planning viewport.                                               | The viewport is not an administrative-boundary or facility source.                       |
| Mapify                | Organised the infrastructure taxonomy as a mind map.                                                 | Organising concepts does not verify access claims.                                       |
| Mapbox                | Checked a bounding box and rendered 46 actual Parramatta parking/toilet source points for visual QA. | No search/geocoder results were persisted; no wheelchair-routing capability is asserted. |
| AI Task Brief Builder | Refined the delivery goal and scope.                                                                 | Native packaging was unspecified; no binary delivery is inferred.                        |

Map Builder also created an 18-marker companion review map, selecting two records per category in each study window from this same snapshot. Each marker retains its OSM link, source-report status, geometry precision and attribution. The [companion draft](https://mapbuilder.app/map?draft=flT--Lf4om7R_zgZz4fOwg&utm_source=chatgpt) is a sample, not the full dataset or a routing service; Map Builder reported a 30-day retention period unless saved there.

These session actions support scoping and review. At module load, the public bundle reads the unchanged packaged OSM snapshot, applies compatible derived ABS associations from `data/community-infrastructure/atlas-associations.json`, and retains the small source metadata and council-reference registry. Requests filter that prepared bundle; they do not call these tools, ABS or Digital Atlas, or load raw boundary polygons. The external ABS links open the relevant source website when selected.

The canonical Vercel project for `mapable.com.au` is `mapableau`, as verified through its project-domain records. This work prepares a preview against that existing project. A deployment or readiness claim requires its own successful build and HTTP/browser evidence; this document does not assert a production release or change to the canonical domain.

## Study windows and source selection

These are fixed rectangles around town centres, **not local government area boundaries or complete facility inventories**. The authoritative configuration is [`config.ts`](../../lib/access/community-infrastructure/config.ts).

| Identifier   | Display name      | West, south, east, north           |
| ------------ | ----------------- | ---------------------------------- |
| `parramatta` | Parramatta centre | `150.99, -33.83, 151.02, -33.8`    |
| `penrith`    | Penrith centre    | `150.68, -33.77, 150.71, -33.74`   |
| `blacktown`  | Blacktown centre  | `150.895, -33.78, 150.925, -33.75` |

The Overpass query selects standalone toilets; venues reporting toilets; parking objects with specified disability-space information; parks, gardens, playgrounds and squares. A zero `capacity:disabled` is retained as a reported count. The query does not enumerate every parking space, path, kerb, building or amenity.

An OSM object can produce separate category features, for example a park and toilets reported at that park. Counts therefore describe category projections, not necessarily distinct sites. Nearby records are not automatically conflated. A park/garden category does not establish unrestricted public entry; source access restrictions remain visible.

### Imported snapshot reviewed on 28 November 2026

The following values were computed directly from `osm-snapshot.json` after import. Retrieval times below are on 28 November 2026 in Sydney (AEDT); the dataset retains full ISO timestamps in UTC.

| Window     | OSM input objects | Parking projections | Toilet projections | Public-space projections | Total projections | Retrieved  |
| ---------- | ----------------- | ------------------- | ------------------ | ------------------------ | ----------------- | ---------- |
| Parramatta | 173               | 20                  | 33                 | 112                      | 165               | 21:04:40   |
| Penrith    | 311               | 122                 | 25                 | 153                      | 300               | 21:09:23   |
| Blacktown  | 103               | 17                  | 9                  | 72                       | 98                | 21:10:09   |
| Total      | 587               | 159                 | 67                 | 337                      | 563               | Per window |

Across those 563 projections, wheelchair status is unknown for 535, reported yes for 24, limited for one and no for three. This describes the imported source fields, not the prevalence of accessible or inaccessible infrastructure. Most records require additional access evidence before they can support individual journey decisions.

## Architecture and the GAIS contract

The normalizer constructs the existing `GaisFeature` type and calls `gaisFeatureToGeoJson`. `CommunityInfrastructureFeature.properties` extends `GaisGeoJsonFeatureProperties` with category, source, geometry-role and raw-tag fields. It therefore shares GAIS evidence vocabulary and GeoJSON projection, rather than creating another verification system. See [GAIS convergence](../architecture/gais-convergence.md).

The initial community endpoint is a snapshot-backed read adapter. It does **not** alter the existing Prisma-backed GAIS queries, create `AccessPlace` records, add observations to moderation or enable routing. The single community contract is available for web and future platform adapters; the existing GAIS APIs retain their own current scopes and flags.

### Identity and geometry

- `source.id`: `osm:<node|way|relation>:<numeric-id>`.
- Feature `id`: the source identity plus `:<parking|toilet|public_space>`.
- `source.url`: the specific OSM object, not an inferred venue website.
- GeoJSON coordinates use longitude, latitude. Leaflet marker construction reverses them for its latitude/longitude API.
- Nodes use `geometryRole: mapped_point`; ways and relations use `approximate_bbox_centre` from Overpass. A representative centre can be outside the original polygon and is not an entrance or individual bay.
- Every feature has `routeEndpoint: false`; collection metadata has `liveNationalRouting: false`.

Invalid identities, coordinates and malformed source responses are rejected. Representative points outside the selected study rectangle are omitted. Exact geometry validation and boundaries are implemented in the normalizer and its focused tests.

### Evidence and dates

Every imported feature retains `COMMUNITY_REPORTED` GAIS evidence, with `claimState: source_reported_not_independently_verified` in collection metadata. A `wheelchair=yes` tag is a source claim; it does not promote the record to independently verified status.

| Field                               | Meaning                                                         |
| ----------------------------------- | --------------------------------------------------------------- |
| `source.retrievedAt`                | When this source response was retrieved.                        |
| `source.sourceUpdatedAt`            | Valid OSM object edit timestamp, where supplied.                |
| `source.checkedAt` / `checkedScope` | A valid source check/survey date and its scope, where supplied. |
| Area `osmBaseTimestamp`             | Overpass's source database timestamp, where supplied.           |
| Snapshot `generatedAt`              | When the packaged snapshot was generated.                       |
| Response `meta.generatedAt`         | Retrieval timestamp of the selected area's snapshot.            |

No feature-wide `observedAt` is invented from these dates. Generic `check_date` is labelled as an existence check without established access details. A venue-toilet projection prioritises `check_date:toilets:wheelchair`; other projections use `check_date:wheelchair`, with documented fallbacks in code. Invalid or future calendar dates are excluded from normalized check fields while raw allowlisted tags remain available. Sydney's calendar day is used when evaluating source dates.

### Unknown access and venue toilets

The wheelchair field preserves `yes`, `limited`, `no` and `designated`. Missing or unrecognized values become `unknown`, not `no`; raw source values remain inspectable. Unknown results are included by default.

A venue with `wheelchair=yes` and `toilets=yes` does not establish wheelchair access to its toilets. A hosted toilet projection uses `toilets:wheelchair` independently and labels general venue hours/access/fees as venue information. A standard changing-table tag describes baby-changing provision; it does not establish an adult table, hoist or Changing Places facility.

Dimensions, slopes, opening schedules and restrictions are retained as source text. The current layer does not calculate standards compliance, open-now status, route suitability, parking vacancy or equipment operation. Category-specific missing details are shown explicitly.

## Public API and export

`GET /api/access/community-infrastructure` returns `application/geo+json` with a `FeatureCollection`, source attribution and metadata. It is public and does not set a session cookie. Successful responses use a five-minute public cache and one-hour shared-cache directive; invalid queries return HTTP 400, `INVALID_QUERY` and `Cache-Control: no-store`.

This exact endpoint supports anonymous `GET`, `HEAD` and `OPTIONS` for external map clients. Next.js derives HEAD handling from GET; the explicit OPTIONS handler returns 204. CORS permits `Access-Control-Allow-Origin: *`, accepts the `Accept` header and exposes `Link`. It does not enable credentialed requests or accept authorization headers through its preflight. External clients should omit credentials. An exact-path rule in `vercel.json` matches this public endpoint; unrelated APIs retain their existing CORS policy.

| Parameter    | Accepted values/default                                                              |
| ------------ | ------------------------------------------------------------------------------------ |
| `area`       | `parramatta`, `penrith`, `blacktown`; default `parramatta`.                          |
| `category`   | `parking`, `toilet`, `public_space`, `all`; default `all`.                           |
| `wheelchair` | `yes`, `limited`, `no`, `designated`, `unknown`, `all`; default `all`.               |
| `council`    | A council registry ID, or `all` (default); only definite point matches are included. |
| `limit`      | Integer 1–500; default 500.                                                          |
| `offset`     | Integer 0–100000; default 0.                                                         |
| `bbox`       | Optional `west,south,east,north`, wholly inside the selected study window.           |
| `format`     | Optional `geojson`; no other output format.                                          |

Unknown or repeated parameters, malformed bounds, unsupported values and excessive URL length are rejected. `area=all` is not a public API value: `all` is a manual-refresh command option.

Example requests:

```text
/api/access/community-infrastructure?area=parramatta
/api/access/community-infrastructure?area=penrith&category=parking&wheelchair=unknown
/api/access/community-infrastructure?area=blacktown&category=toilet&format=geojson
/api/access/community-infrastructure?area=parramatta&council=cumberland_city
```

`featureCount`, `totalMatched` and `truncated` distinguish the response page from the full match count. `dataStatus: not_loaded` means the area has no imported snapshot; it is different from a loaded snapshot with zero filtered matches. The UI's download link preserves selected filters and returns the same bounded API page. Clients exporting more than 500 matches must page with `offset`; the list's “show more” reveals more already-fetched records and does not perform server pagination.

### Council and local-government linkages

The reviewed NSW Spatial Services extract contains six complete council polygons intersecting the larger study envelope. The maintainer importer validates its original bytes, SHA-256, receipt, count, coordinates and polygon structure before matching each displayed facility point. Full geometry stays out of the request and client bundles. The matched council IDs are MapAble registry identifiers, not ABS statistical codes; source `abscode`, object ID and UUID remain separate.

The regenerated snapshot has 157 City of Parramatta matches and eight Cumberland matches within the Parramatta study window, 300 Penrith matches and 98 Blacktown matches. All 563 are single interior-point matches in this extract. The original OSM attributes and source retrieval times are unchanged. A place's study window, jurisdiction, owner, operator and access conditions remain distinct fields or evidence questions.

Each feature's `councilJurisdiction` records `matched`, `ambiguous` or `unmatched`, the display coordinate, candidate councils, method, boundary source and retrieval date, and `assetOwnership: not_established`. Any edge touch or overlapping council match remains ambiguous. A point derived from an OSM area centre describes that representative point only; it does not establish the whole site's jurisdiction or an entrance.

`meta.councilLinkage` includes official reference links for councils matched in the selected window. Its counts cover the whole window before category, wheelchair, council, bounding-box or pagination filters; `meta.totalMatched` describes the filtered result. The interface states this scope and shows unknown or ambiguous associations explicitly. There are 18 reviewed reference links across the four councils represented by current records. Their `importEnabled: false` and `bulkReuseStatus: not_established` are separate from the licensed boundary source.

The API accepts registry IDs `city_of_parramatta`, `cumberland_city`, `penrith_city`, `blacktown_city`, `fairfield_city` and `the_hills_shire`; a valid council without matches in the selected window returns zero results. Council-wide inventory or ABS population queries are not implied. See the [council linkage and delivery brief](community-infrastructure-councils.md) for sources, geometry limits and future asset-ID crosswalks.

### Independent ABS statistical geography

Each feature's `properties.statisticalGeography` records a separate match of its displayed coordinate to [ABS ASGS Edition 3 LGA 2021 layer 0](https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/LGA/MapServer/0). It retains `status`, `method: display_point_in_polygon`, candidate `matches`, exact source code/name/object ID, `geographyType: LGA`, `geographyVintage: 2021`, boundary source and retrieval date. `dataByRegionUrl` links a definite area to the ABS website. The ABS code is read from that source, never inferred from a council name or the NSW `abscode`.

The six-polygon source was retrieved on 29 November 2026 and is preserved with exact bytes, query and checksum. The independent derivation produced 157 Parramatta (`16260`) and eight Cumberland (`12380`) statistical matches in the Parramatta window, 300 Penrith (`16350`) matches and 98 Blacktown (`10750`) matches, with no ambiguous or unmatched associations. These derived associations are stored separately in `atlas-associations.json`; the published `osm-snapshot.json` retains its preceding bytes, including original feature attributes, identities, retrieval/base timestamps, council associations and generation time. The sidecar's `sourceSnapshotGeneratedAt` is an exact anchor to that existing source artifact; it is not a new retrieval or inspection time, and no separate derivation timestamp is supplied. Agreement in this sample does not establish polygon equivalence or a current-to-2021 council crosswalk.

The module-load attachment in `atlas-associations.ts` checks the exact snapshot-generation/source/vintage anchors. A per-area retrieval, OSM base timestamp, input count, feature count or identity-keyset mismatch rejects that area's sidecar. Individual attachment also checks display coordinates, matching feature/property IDs and area identity, the feature's `source.retrievedAt` against its area's retrieval time, and nested association provenance. A mismatch leaves a missing statistical association unjoined and never changes a facility's original fields. Any existing own `statisticalGeography` property takes precedence, including incompatible embedded data; it is preserved rather than replaced by a sidecar fallback. `atlas-context.ts` still excludes incompatible embedded evidence from definite counts. This packaging does not change the public `properties.statisticalGeography` or `meta.atlasContext` contract; it preserves provenance while keeping the original source snapshot unchanged. The sidecar remains a required, syntactically valid JSON import at build time; these compatibility fallbacks apply to its contents, not to a deleted or unparsable file.

`meta.atlasContext` exposes `mode: independent_statistical_boundary_match`, the attributed `boundarySource`, `statisticalAreas`, and separate ambiguous/unmatched/not-joined counts. `countsScope: whole_study_window_before_filters` means all its counts precede category, wheelchair, council, bbox and pagination filters. They count category projections within the bounded window, not whole-LGA facilities. `meta.totalMatched` remains the filtered result count. Missing or incompatible source/vintage/retrieval/coordinate evidence is not counted as a definite statistical match.

`demographicDataStatus: not_imported` is explicit. The endpoint adds no population values, prevalence estimates, new atlas query parameters or demographic network calls. The API's source metadata and attribution cover ABS separately from OSM and NSW. The [data atlas brief](community-infrastructure-data-atlas.md) explains geography vintage versus observation date, source rights, integrity controls and the gates for any future regional statistics import.

ABS region links use `lyr=lga&rgn=CODE` without a pinned release/vintage parameter. They open the current external service, so check its destination geography and reference period before using statistics or comparing areas. The local marker association remains explicitly LGA 2021.

## Interface, accessibility and privacy

The page starts in list mode. Filters are labelled, result status is announced politely, and source details have explicit disclosure controls. “Map + list” loads Leaflet on request. Letter-and-colour markers have accessible labels and focus the corresponding list card; users can skip the map. Tile or map failure leaves the list available. Network failure, unloaded coverage and no filter matches have separate messages and recovery behaviour.

The **Regional data atlas** panel starts collapsed and provides labelled ABS 2021 codes, whole-window counts, source dates and external regional links. Statistical geography also appears in the feature's evidence disclosure; it is not an accessibility attribute. Current council jurisdiction is labelled separately, and the panel states that demographic values are not imported. These controls and source information remain available without opening the map.

WCAG 2.2 AA is the acceptance target. Component tests cover focus, list/map parity, source-text safety, filter/export consistency, dates and recovery. Dedicated Playwright scenarios now cover this actual route's narrow-layout reflow, keyboard behaviour, disclosures and automated axe checks; the executed results must be recorded for the tested commit. The earlier repository accessibility pass covered other routes, not this page. Neither unit tests nor browser automation establish full assistive-technology compatibility or participant usability. Screen reader, switch/AAC, text enlargement and real-device checks remain explicit release evidence.

This component does not request GPS, send access profiles or create a private journal. Public tags are allowlisted, text bounded and mapper identity fields omitted. Source strings are rendered as text. Site-wide scripts and hosting logs remain part of the wider application's privacy assessment; this feature does not certify their behaviour. Participant reports would require the existing consent, moderation and audit controls before a future write path is enabled.

The map uses `NEXT_PUBLIC_OSM_TILE_URL`, falling back to standard OSM tiles, and `NEXT_PUBLIC_MAP_ATTRIBUTION` for additional provider credit. OSM attribution remains visible. Provider changes require appropriate attribution/terms review. No offline tile-prefetch feature is implemented; [OSM's tile policy](https://operations.osmfoundation.org/policies/tiles/) applies independently of the data licence.

## File layout and verification commands

| Path                                                                         | Responsibility                                                                                         |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `lib/access/community-infrastructure/types.ts`                               | Community contract extending GAIS.                                                                     |
| `lib/access/community-infrastructure/config.ts`                              | Windows, limits, source notice and bounded Overpass query.                                             |
| `lib/access/community-infrastructure/normalise.ts`                           | Identity, categories, source dates, claims and GAIS projection.                                        |
| `lib/access/community-infrastructure/service.ts`                             | Query validation and immutable snapshot filtering.                                                     |
| `lib/access/community-infrastructure/atlas-types.ts`                         | Statistical-geography and source contract.                                                             |
| `lib/access/community-infrastructure/atlas-source.ts`                        | Reviewed ABS source metadata; no raw polygon import.                                                   |
| `lib/access/community-infrastructure/atlas-associations.ts`                  | Sidecar contract and guarded attachment to a new prepared snapshot; original facilities are preserved. |
| `data/community-infrastructure/atlas-associations.json`                      | Derived ABS associations anchored to the unchanged source snapshot and per-area evidence.              |
| `lib/access/community-infrastructure/atlas-geometry.ts`                      | Maintainer-only ABS receipt validation and point matching.                                             |
| `lib/access/community-infrastructure/boundary-geometry.ts`                   | Shared polygon, coordinate and edge operations for both independent geography sources.                 |
| `lib/access/community-infrastructure/atlas-context.ts`                       | Runtime whole-window statistical context from precomputed associations.                                |
| `scripts/refresh-community-infrastructure.ts`                                | Manual import and atomic snapshot replacement.                                                         |
| `components/accessibility-map/community/CommunityInfrastructureExplorer.tsx` | Filters, list, states, evidence cards and export.                                                      |
| `components/accessibility-map/community/CommunityInfrastructureMap.tsx`      | Optional Leaflet renderer and tile failure handling.                                                   |
| `components/accessibility-map/community/CommunityAtlasInformation.tsx`       | Collapsed regional panel and feature statistical-evidence disclosure.                                  |
| `components/accessibility-map/community/presentation.ts`                     | Labels, dates and safe attribution text.                                                               |

From the repository root, refresh all configured windows manually:

```bash
node --import tsx scripts/refresh-community-infrastructure.ts all
```

A single area identifier can replace `all`. The Node import form avoids the standalone `tsx` CLI's IPC limitation in this execution environment. Dependencies and source network access are required. Do not treat failure to reach Overpass as an empty successful import.

For an already downloaded raw response, the script also accepts `--from-file AREA FILE --retrieved-at ISO_TIMESTAMP`. This mode requires one supported area, a bounded raw JSON file and the recorded receipt timestamp from that original retrieval. It runs the same normalizer and atomic replacement logic; it does not grant authority to relabel an old source as freshly retrieved. The reviewed three-window snapshot was populated through this mode after fixed bounded Overpass responses were downloaded separately.

To regenerate the separate ABS association artifact from the pinned local sources while leaving `osm-snapshot.json` byte for byte unchanged, run:

```bash
node --import tsx scripts/refresh-community-infrastructure.ts --atlas-sidecar
```

This local-only command validates source inputs, derives associations for loaded records and atomically replaces `atlas-associations.json`. It records the source snapshot and area anchors used, together with record identity, coordinate and source-time guards. It makes no upstream request and does not refresh OSM source dates. A failed derivation preserves the previous artifact and source snapshot.

The existing `--relink-geographies` option remains a separate full-snapshot operation: it recomputes both council and ABS associations locally and replaces the generated snapshot, updating its generation time. Normal OSM refresh and `--from-file` first materialize compatible sidecar associations into the working snapshot before updating its global generation time. A one-area refresh therefore retains compatible context for untouched areas while recomputing associations for the refreshed area; incompatible sidecar context is not carried forward. Those embedded associations take precedence over the old sidecar, whose snapshot-generation anchor no longer matches. Boundary release updates require separate source/rights review; none of these options silently downloads a new boundary release. Review source integrity, guard compatibility and the resulting diff before publication.

Run the focused tests:

```bash
corepack pnpm exec vitest run tests/community-infrastructure.test.ts tests/community-infrastructure-api.test.ts tests/community-infrastructure-councils.test.ts tests/community-infrastructure-atlas.test.ts tests/community-infrastructure-atlas-context.test.ts tests/community-infrastructure-atlas-associations.test.ts tests/community-infrastructure-ui.test.tsx tests/community-infrastructure-map.test.tsx tests/map-geojson.test.ts
```

The preceding implementation review at commit `d280120825d2439acb1ee4f09247995fc8fb7df4` recorded 101 passing focused tests: 31 normalization/source-semantics, 35 API/snapshot/linkage, 17 boundary geometry/provenance, 13 interface, three real-Leaflet marker-interaction and two shared map-GeoJSON tests. Its full TypeScript check passed with a 6,144 MB Node heap limit, and all ten returned PR workflows subsequently completed successfully. That historical count does not include the new atlas tests. Hosted review exposed missing Enter/Space activation on custom markers; real-renderer tests reproduce that failure and verify explicit keyboard activation, default prevention, repeat handling, labels, mouse behaviour and cleanup. The pull request records current test, deployment and browser results for its exact commit. Local tests and browser checks do not establish a production release or complete assistive-technology assessment.

The new dedicated browser coverage is in `tests/a11y/community-infrastructure.spec.ts`, registered in `playwright.config.ts`. It exercises the real snapshot API, regional/council disclosures, 320px reflow, keyboard map/list interaction and automated axe scenarios. Run it with the repository's configured Playwright environment and record the tested head and result; a test's presence alone is not evidence that it passed.

Review data diffs, attribution, category semantics, source timestamps and test output before publishing a refreshed snapshot. The importer bounds source bytes/elements, rejects partial/capped/error responses, refuses unexplained empty refreshes and replaces the snapshot atomically only after the selected refresh succeeds. No automatic upstream OSM contribution occurs.

## Related intake work and source expansion

At this review, related work remained in open, unmerged pull requests:

- [PR #681: OSM Commons intake](https://github.com/ausdisau/mapableau-new/pull/681): research flag off, no runtime activation.
- [PR #586: NPTM intake](https://github.com/ausdisau/mapableau-new/pull/586): gated moderation intake; no NPTM import supplied by this change.

This read-only display snapshot complements those intake proposals. It does not silently reuse unavailable branch code, turn on research flags, publish moderated records or bypass their approval flow. Reassess overlap before either intake PR merges.

The existing [source registry](../../lib/access/data-sources/registry.ts) marks OSM and NPTM as operational-import candidates. That metadata is not proof of an executed import or settled terms for a specific current release. The [Australian source register](community-infrastructure-sources.md) records exact-source licensing, freshness and schema questions. NPTM, Changing Places, council facility inventories and TfNSW occupancy have not been imported by this slice. The separate council-boundary association and reference links described above are implemented.

Mapbox presentation, AnyWhereMap exploration and Mapify organisation do not become authoritative accessibility sources merely because they display or organise records. React Native and Electron are proposed consumers of the public contract; no native binary or parallel application is delivered. See the [platform adaptation brief](community-infrastructure-platforms.md).

The supplied NHVR planner reference is assessed in the [routing integration brief](community-infrastructure-routing.md). It concerns heavy-vehicle network access and does not supply wheelchair-route evidence. The [symbol provenance record](community-infrastructure-symbols.md) documents the three locally served NPS category symbols and retained repository licence. The National Public Toilet Map is available as a direct lookup link in the interface while its additional dataset intake remains separate.

The [built-environment evidence brief](community-infrastructure-built-environment.md) checks the supplied architectural article against official Australian sources and proposes scoped measurement evidence without an automatic compliance result. The [PubMed and JSTOR research brief](community-infrastructure-research.md) distinguishes participant research, interpretive scholarship and design inferences; software tests do not establish participant outcomes. The [ABS context brief](community-infrastructure-abs-context.md) assesses the supplied API description for future area-level context, with explicit geographic and measure boundaries. The [healthcare public-data brief](community-infrastructure-healthcare.md) records the inspected US catalog limits and Australian facility-identity candidates; a healthcare listing does not establish physical access.

The [local-government data atlas brief](community-infrastructure-data-atlas.md) documents the implemented independent ABS LGA 2021 point association and regional links, plus Digital Atlas and ALGA source discovery. It keeps current administrative boundaries, statistical LGA vintages, observation years and facility evidence distinct. Population values, national facility coverage and demographic observations remain outside this implementation.

## Failure recovery, rollback and next gates

| Condition                                            | Behaviour or required response                                                                                                            |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Source refresh fails or is incomplete                | Preserve the previous snapshot; investigate and retry manually.                                                                           |
| Pinned NSW or ABS geography/receipt fails validation | Stop import or relink before writing; preserve the prior snapshot and review the exact source bytes and receipt.                          |
| Statistical association is absent or incompatible    | Retain facility discovery and expose explicit not-joined/unavailable context; do not infer an ABS code from council identity.             |
| Public query is invalid                              | Return bounded noncacheable error without source calls.                                                                                   |
| User changes filters while a request is pending      | Cancel/ignore the superseded response.                                                                                                    |
| Map or tiles fail                                    | Retain list access and show a status message.                                                                                             |
| Incorrect source claim reported                      | Human review of source and snapshot; do not silently upgrade or erase evidence.                                                           |
| Regression after release                             | Restore the prior reviewed code/snapshot through the normal deployment workflow; no database migration rollback is needed for this slice. |

Restore matching code, geometry source/receipt versions and the appropriate snapshot/sidecar pair together. The packaged source snapshot is unchanged by this sidecar addition; rejecting incompatible derivative contents leaves source facility discovery available without a fabricated statistical match. Removing the sidecar file also requires reverting its code import through the reviewed rollback. An older derivative must not be reapplied to a different source snapshot when its guards fail. Geography retrieval, sidecar snapshot anchors and full-snapshot relink dates never become facility inspection dates. No participant records are needed for this recovery path.

Proposed owners are the Access engineering lead for contract/imports, a data steward for source releases/licensing, the frontend maintainer for map/list parity, and participant reviewers for usability. These roles require assignment before expansion.

Next gates are recorded import/test/browser evidence for this bounded slice; participant review of useful missing details; exact-release approval for any additional source; reconciliation with the open intake PRs; and explicit route-graph evidence before any navigation claims. Any later native or desktop delivery requires its own compatibility, security, accessibility and release checks.
