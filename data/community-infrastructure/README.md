# Community infrastructure source snapshots

**Review date:** 29 November 2026, Australia/Sydney.

**Status:** Implemented, not independently verified in production.

This directory contains a bounded, manually refreshed OpenStreetMap extract for three fixed Western Sydney study windows, reviewed NSW administrative and ABS LGA 2021 statistical boundary extracts, and official council reference links. Facility information remains source-reported rather than independently assessed by MapAble. Window rectangles are defined in `lib/access/community-infrastructure/config.ts`; they are not council boundaries. Participants can inspect source information without providing a disability profile or location history.

## Files and source roles

| File                                   | Role                                                                                                                                                                                                            |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `osm-snapshot.json`                    | Original OSM facility projections, source evidence and council associations. This publication preserves the preceding file byte for byte; ABS associations are supplied separately.                             |
| `atlas-associations.json`              | Derived ABS LGA 2021 associations, anchored to the source snapshot generation and per-area evidence. Applied through guarded module-load attachment without rewriting OSM data.                                 |
| `nsw-lga-boundaries.geojson`           | Six complete NSW Spatial Services polygons intersecting the source query envelope. The source service returned EPSG:4326 coordinates from its EPSG:7844 layer. No local clipping or simplification was applied. |
| `nsw-lga-boundaries-receipt.json`      | Exact source/query URLs, retrieval time, CRS, source count, byte length, SHA-256, source fields, licence and attribution evidence.                                                                              |
| `abs-lga-2021-boundaries.geojson`      | Six complete ABS statistical LGA 2021 polygons intersecting the bounded source envelope; exact 2021 codes are retained. Server output is EPSG:4326 from EPSG:3857, without local clipping or simplification.    |
| `abs-lga-2021-boundaries-receipt.json` | Exact ABS source/query URLs, count check, geography type/vintage, retrieval, integrity, identities, licence and attribution evidence.                                                                           |
| `council-references.json`              | Six council identities and 18 official lookup links. Every link has `bulkReuseStatus: "not_established"` and `importEnabled: false`; these are references, not imported council facility feeds.                 |

## Current implementation and architecture

The two boundary GeoJSON files are used by the maintainer importer. At module load, the public bundle reads the unchanged OSM snapshot and attaches compatible ABS associations from `atlas-associations.json`. `applyAtlasAssociations` in `lib/access/community-infrastructure/atlas-associations.ts` checks exact snapshot-generation/source/vintage anchors and rejects an area's sidecar when its retrieval/base timestamps, counts or identity keyset differ. Individual attachment checks display coordinates, matching feature/property IDs and area identity, the feature's `source.retrievedAt` against its area's retrieval time, and nested association provenance. Missing or incompatible derivative records leave a missing statistical association unjoined and never change facility fields. Any existing own `statisticalGeography` property takes precedence, including incompatible embedded data; it is preserved without sidecar fallback. The sidecar file remains a required, syntactically valid JSON import; these guards handle incompatible contents rather than a missing or unparsable file.

Public requests filter this prepared bundle using the small source metadata and reference registry; they do not load raw boundary geometry or query an external source. `councilJurisdiction` and `statisticalGeography` remain independent, deterministic display-point matches. The second is not a crosswalk derived from the first. The public field names remain unchanged, including `meta.atlasContext` with whole-window counts and `demographicDataStatus: not_imported`.

The checked-in `osm-snapshot.json` retains its preceding bytes, formatting and generation time. This publication adds the small derived association file rather than rewriting that source snapshot. The pinned NSW and ABS source GeoJSON bytes also remain unchanged and continue to match their receipts.

## Data licences and attribution

The OSM-derived facility data in `osm-snapshot.json` is © OpenStreetMap contributors and is made available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). See [OSM copyright and attribution](https://www.openstreetmap.org/copyright). Retain OSM source IDs, attribution and licence fields in redistribution.

The boundary source is NSW Spatial Services' [LocalGovernmentArea layer 8](https://portal.spatial.nsw.gov.au/server/rest/services/NSW_Administrative_Boundaries_Theme_multiCRS/FeatureServer/8). Its item licence metadata links [Spatial Services copyright](https://www.spatial.nsw.gov.au/copyright); the recorded licence is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The receipt preserves the extraction date and rights evidence, including the inconsistent direct retrieval of the copyright page. Retain the boundary attribution with its derived council associations:

> © State of New South Wales (Spatial Services, a business unit of the Department of Customer Service NSW). For current information go to spatial.nsw.gov.au.

Keep these source licences distinct from each other and from the application's source-code licence. Boundary reuse rights do not confer rights to bulk-copy council pages, facility databases, logos or third-party map imagery. Council links remain reference-only until the exact facility release and its permitted reuse have been reviewed.

The statistical geography source is [ABS ASGS Edition 3, Local Government Areas 2021, layer 0](https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/LGA/MapServer/0). The [service metadata](https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/LGA/MapServer) records [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) unless otherwise noted. Preserve the separate ABS attribution with its derived associations:

> Australian Bureau of Statistics, Australian Statistical Geography Standard (ASGS) Edition 3, Local Government Areas 2021.

The ABS raw response is 687,415 bytes with SHA-256 `b196d698cf3e15f0ba4b523b2901db3993a275df920710e8aa5e84dde9c520f2`; it contains six features and agrees with the independently retrieved source count of six. Retrieval was `2026-11-29T03:17:01.705475+00:00` (29 November 2026, 14:17:01 AEDT). The source envelope is `[150.675, -33.835, 151.025, -33.735]`. The receipt retains exact query parameters and metadata receipt hashes. Original source bytes are excluded from automatic formatting so their recorded integrity remains reproducible.

The receipt's `sourceMetadataReceipts` entries are historical capture receipts for the ABS service and layer metadata. They retain the original request URLs, capture times, byte counts and hashes; the corresponding response bodies are not bundled in this directory. Those receipt hashes are not a claim that the missing bodies can be revalidated from the repository. A later metadata retrieval must receive its own dated receipt and must not be substituted for the historical capture.

The raw ABS codes are `10750` Blacktown, `12380` Cumberland, `12850` Fairfield, `16260` Parramatta, `16350` Penrith and `17420` The Hills Shire. They are identified as **LGA 2021**, not current legal council identifiers. Historical `asgs_loci_uri_2021` values remain verbatim in the extract, but the retired linked-data demonstrator is not used as a product navigation target. The exact extraction's licence does not establish reuse rights for a future statistical observation release.

## Refresh

Run `node --import tsx scripts/refresh-community-infrastructure.ts all` from the repository root after installing the pinned dependencies with `corepack pnpm install --frozen-lockfile`. A single study area identifier can replace `all`. The script makes sequential bounded requests to a fixed Overpass endpoint, limits response bytes, rejects partial/error/capped/malformed results and refuses empty refreshes. All selected areas must succeed before the file is atomically replaced. Review the data diff, tests and attribution before publication. No automatic upstream OSM edits occur.

The same script reads both local boundary GeoJSON files and their receipts, checks bounded structure, checksum, byte count, source count, CRS, identities, query scope and required fields, then computes each feature's independent display-point associations. ABS source/vintage and retrieval metadata must match the reviewed runtime source definition. A point outside the recorded extraction envelope is rejected. Updating boundaries is a separate maintainer review: retain the exact new response and receipt, verify rights and scope, update matching source metadata and relink all affected areas. The normal refresh does not silently fetch a newer boundary release.

To regenerate the separate ABS associations for loaded windows using local source files, run:

```bash
node --import tsx scripts/refresh-community-infrastructure.ts --atlas-sidecar
```

This local-only command validates source inputs and atomically replaces `atlas-associations.json`. It leaves `osm-snapshot.json` byte for byte unchanged and makes no request to Overpass, ABS or NSW Spatial Services. The derivative records `sourceSnapshotGeneratedAt` as an exact anchor to the existing artifact, per-area retrieval/base timestamps and counts, and associations keyed by feature identity with coordinate/source-time guards. It has no separate derivation timestamp. A failed derivation preserves both the prior sidecar and source snapshot; the source anchor does not represent a new retrieval or field inspection.

The existing `--relink-geographies` option remains available for a deliberate full-snapshot rewrite: it recomputes both geographic associations locally, preserves OSM source dates and updates snapshot generation time. Normal refresh and `--from-file` import first materialize compatible sidecar associations before changing that global generation time. A one-area refresh therefore preserves compatible context for untouched areas while embedding freshly computed associations for the selected area. Incompatible sidecar context is not carried forward. The embedded statistical associations take precedence over the old sidecar, whose generation anchor no longer matches. After a source refresh, rebuild the sidecar when needed; never reuse incompatible anchors to force an old derivative onto new facilities.

If the runtime cannot reach Overpass, a maintainer can download the exact query returned by `buildCommunityOverpassQuery(area)` from the same endpoint, retain its receipt timestamp, and use `node --import tsx scripts/refresh-community-infrastructure.ts --from-file AREA /absolute/path/response.json --retrieved-at ISO_TIMESTAMP`. This uses the same bounded parsing, area filtering and atomic replacement. `ISO_TIMESTAMP` is the recorded time the source response was received, not the later import time or a field survey date. This is a local maintainer command, not a public file-upload API. It cannot authenticate the origin of a supplied file; retain the original download receipt for review.

Public API requests do not contact Overpass, Nominatim, Mapbox, ABS, Digital Atlas, Spatial Services, council websites or participant databases. A failed refresh or full relink preserves the last written snapshot; a failed sidecar derivation preserves the last written sidecar and leaves the snapshot untouched. Missing areas remain `not_loaded`, not a statement that no facilities exist. Dates record retrieval and source editing separately; a source check date is scoped and never promoted to a whole-site inspection. Boundary retrieval/modification dates are not facility inspection dates.

## Precision

OSM nodes are source mapped points. Ways and relations use Overpass bounding-box centres and are marked `approximate_bbox_centre`; they may not lie at an entrance, bay or even inside the original polygon. The public facility layer remains a point-discovery layer. It does not establish a pedestrian graph, accessible route, current parking vacancy or equipment availability. Multi-category source objects produce separately identified category features. Nearby duplicates are not automatically conflated.

Council association uses `display_point_in_polygon`; it does not establish asset ownership, operation, maintenance responsibility or verified access. Holes are respected. Boundary-edge touches and overlapping candidates are ambiguous; zero matches are unmatched. A numerical tolerance of `1e-10` degrees is not a positional-accuracy buffer. Source `abscode` values remain unchanged and are not treated as verified five-digit ABS geography codes.

The current stored snapshot has 563 matched category projections: Parramatta's study window contains 157 City of Parramatta associations and eight Cumberland associations; Penrith has 300 and Blacktown has 98. There are no ambiguous, unmatched or unjoined records in this snapshot. These counts are not distinct council-owned asset counts.

The independent ABS LGA 2021 join also has 563 definite matches: the Parramatta window contains 157 Parramatta (`16260`) and eight Cumberland (`12380`) statistical matches; Penrith has 300 (`16350`) and Blacktown has 98 (`10750`). The derived sidecar has no ambiguous or unmatched statistical associations for these source records; compatible attachment supplies those associations to the public bundle. Identical sample counts do not prove that NSW administrative and ABS statistical polygons are equivalent. Runtime atlas totals describe the whole selected window before filters and pagination, not a whole-LGA inventory or population denominator.

Regional links use the ABS Data by region `lyr=lga&rgn=CODE` route. That URL has no pinned release/vintage parameter and opens the current external service. Check its destination geography and reference period before using statistics or making comparisons; the local marker association remains explicitly LGA 2021. No statistical observations, population allocation, disability prevalence or current-versus-2021 geography correspondence have been imported.

## Privacy, accessibility, tests and recovery

These public source extracts contain no participant health profile, consent record, address or journey history. The importer does not require those data. Participant feedback and field verification require separate consent and human review through the existing application controls. A statistical area cannot establish a person's access needs.

WCAG 2.2 AA is the interface acceptance target. Atlas context remains available as labelled text and native disclosures alongside the list; geography and evidence status are not conveyed solely by map colour. Dedicated browser scenarios cover the actual community route, but their executed result must be recorded against the tested commit. Automated checks do not replace screen-reader, switch/AAC, text-enlargement or participant review.

The focused tests include `tests/community-infrastructure-atlas.test.ts`, `tests/community-infrastructure-atlas-context.test.ts` and the existing council/API/source suites. They check source integrity and geography semantics, separate absent/ambiguous/unmatched states, preserve whole-window count scope and retain attribution on export. `tests/community-infrastructure-atlas-associations.test.ts` independently recomputes the shipped sidecar and covers incompatible snapshot/area anchors, record identity/coordinate/source-time guards, embedded-association precedence and preservation of original source objects. Final CI remains pending for the resulting revision. `tests/a11y/community-infrastructure.spec.ts` supplies the corresponding browser acceptance scenarios. Use the [implementation overview](../../docs/map/community-infrastructure.md) for commands and the change report for execution evidence.

Malformed, truncated, differently scoped or inconsistent sources fail before replacing the selected output; review and retry manually without relabelling the last good source as fresh. Rollback restores matching prior code, source/receipt versions and the appropriate snapshot/sidecar pair through the normal deployment workflow, with no database migration. Rejecting incompatible derivative contents leaves the unchanged source facilities available and must not fabricate a replacement statistical match. Removing the file also requires reverting its code import. Original OSM fields and council evidence remain intact. The Access engineering maintainer owns import/rollback, the data steward reviews releases and rights, and participant reviewers assess usability; named operational ownership remains a release gate.

See [council linkage documentation](../../docs/map/community-infrastructure-councils.md) for matching semantics, focused tests, future asset-ID crosswalks and rollback. National Public Toilet Map, Changing Places and council **facility inventories** remain unimported; their reference sources and rights gates are documented in the [Australian source register](../../docs/map/community-infrastructure-sources.md).

The [data atlas brief](../../docs/map/community-infrastructure-data-atlas.md) records the implemented geography contract, official atlas discovery sources, vintage distinctions and the separate gates for demographic observations.
