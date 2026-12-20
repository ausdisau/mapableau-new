# MapAble Access parking integration

## Current implementation

This compatibility port adds a parking link to both Access landing views in mapableau-new at `/access/parking`. The list is searchable, paginated and usable without an interactive map. It separates the published inventory, verified operator availability and community observations. People with disabilities can review what the source measured and open a mapped point in their navigation app. Transfer clearance, kerbs, slopes, lift operation and an accessible route to a destination require their own evidence.

The national selector contains the eight capitals and 94 regional Significant Urban Areas. The coverage register uses ABS ASGS Edition 3, 2021 SUA allocation data, the latest published SUA geography checked for this change. Edition 4 lists new urban structures and SUA data for October 2027. SUA codes are a discovery index and do not establish council, sensor or parking coverage. Published inventories can serve only part of a selected area. [ABS allocation workbook](https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs/edition-3-july-2021-june-2026/access-and-downloads/allocation-files) · [ABS release schedule](https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs/edition-4-july-2026-june-2031)

| Area | Imported evidence | Coverage and semantics |
| --- | ---: | --- |
| Sydney | 365 records | City of Sydney mobility parking inventory, 485 mapped spaces with counts. No occupancy data. |
| Brisbane | 474 records | In-service accessible parking sign points. Multiple signs can refer to the same zone. No inferred bay count. |
| Perth | 102 records | City of Perth ACROD restriction polygons with a representative point inside each polygon. No inferred bay count. |
| Traralgon–Morwell and Moe–Newborough | 273 records | Latrobe City Council inventory; Moe and Newborough localities grouped under their own centre. Other source localities are listed under the Traralgon–Morwell hub. This is catalogue grouping rather than spatial assignment to an ABS boundary. |
| Gold Coast–Tweed Heads | 782 records | City of Gold Coast designated parking polygons, represented by interior points. Multiple source records can share a point. Tweed Heads is not covered by this council source. |
| Other centres | No imported inventory | Official inventory or live portal links are shown where reviewed. No imported data does not mean there is no accessible parking. |

These are **1,996 source records**, with distinct definitions and no implied total number of bays. Attribution, licence, retrieval time and source edit time are recorded in the snapshot. A source edit time is not a site audit or a sensor observation.

## Operator feed evidence

**Implemented, not independently verified for production.** An explicit adapter allowlist, exact provider/site crosswalk and validation are in place. Only observations scoped to designated accessible bays, with an active restriction, consistent accessible counts and a recent publisher observation timestamp, can appear as verified. Data goes back to unknown after the freshness window, publisher error or unverifiable observation. No active provider is claimed.

| Source | Evidence and current decision |
| --- | --- |
| NSW Park’nPay | Bayside, Ryde, Burwood and Mosman document live sensor information in the official product. MapAble links to the official accessibility portal. A supported machine feed, reuse terms, exact inventory crosswalk and timestamp semantics are unverified. |
| TfNSW On-Street Parking | Transport for NSW announced decommissioning on 2 May 2025 when the vendor stopped delivering real-time data. Excluded from the allowlist. |
| TfNSW Car Park API | The published occupancy schema describes general facility vehicle counts and its `spots` figure excludes disabled and motorcycle spots. Excluded as a source of accessible vacancies. |
| City of Melbourne | Publishes near-real-time sensor data, but the current `kerbsideid` to official permit-only restriction crosswalk is unverified. A direct query on 20 December found the newest status event was 14 December, despite newer `lastupdated` values. The publisher also identifies holiday and construction limitations. Official parking information link only. |
| City of Hobart | Official live map includes selected accessible bays. The user can open it directly. Separately documented off-street dashboard reuse restrictions do not establish permission for ingesting on-street readings. MapAble has no approved feed or stable ID mapping. |

Sources: [NSW Park’nPay portal](https://accessibility.parknpay.nsw.gov.au/) · [Bayside Council](https://www.bayside.nsw.gov.au/community/community-support/people-disability/parknpay-accessible-parking-app) · [decommission notice](https://opendataforum.transport.nsw.gov.au/t/on-street-parking-api/4020) · [Transport for NSW Car Park API](https://opendata.transport.nsw.gov.au/data/dataset/car-park-api) · [Melbourne sensor dataset](https://data.melbourne.vic.gov.au/explore/dataset/on-street-parking-bay-sensors/) · [Hobart live map](https://www.hobartcity.com.au/Services/Parking-and-transport/Parking/Live-parking-availability-map).

Human review and a recorded audit of feed permissions are required before accepting an operator. The data fallback is unknown availability. A newly reviewed operator must document third-party use permission, coverage IDs, designated classification and when restrictions apply, observation and refresh time definitions, health semantics, public status attribution and expected latency. Fixture tests must cover absent, delayed, conflicting and aggregate data. Keep the Park’nPay and Hobart consumer links while any provider connection is pending.

## Architecture, privacy and deployment

- **Access** owns parking discovery and evidence. `GET /api/access/parking` is its read contract for Transport or the existing mobile client. Clients can select a centre, search and page using `q`, `limit` and `offset`. The default page contains at most 50 results and the client can request up to 100. The inventory bundles use verified public data and support the catalogue when the database is unavailable.
- **Community reporting** uses the existing MapAble account and existing Prisma backend. Treat a reported free or full site as an observation for 15 minutes. Authorship and account limits are held privately for report integrity and moderation. Capture clear consent before enabling participant reporting. The read route returns no author identity. Reporting is disabled unless `MAPABLE_PARKING_COMMUNITY_REPORTS=true`. Add a scheduled retention cleanup and moderation process before enabling real-world writes.
- **Neon** uses the existing Prisma provider, `DATABASE_URL` for application access and `DIRECT_URL` for migrations. The checked Sydney Core candidate is `MabAble`. Validate the additive migration on a schema-only branch or an isolated development database with synthetic accounts. Do not reuse a database branch holding production participants for preview. For failure recovery, disable reporting and roll back the app. Preserve source evidence and reports under their applicable retention policy.
- **Vercel**. This patch targets the standalone mapableau-new repository. Its Next.js application is at the repository root. Verify the GitHub SHA, project, preview protection and isolated database binding before deploying or migrating. There are no deployment settings or production infrastructure changes in this patch.

## Source inventory and tests

The licence and source metadata for Sydney, Brisbane City Council, City of Perth, City of Gold Coast and Latrobe City Council are stored alongside their records. The Brisbane and Latrobe scripts preserve unknown bay counts and attribution. The Perth and Gold Coast conversions use a representative interior point for each selected restriction polygon. Use the matched published layer, verify licence, object IDs and geometry, and reconcile counts before refreshing records. Keep Sydney source IDs stable. [Sydney portal](https://www.cityofsydney.nsw.gov.au/lists-maps-inventories/mobility-parking) · [Brisbane dataset](https://data.brisbane.qld.gov.au/explore/dataset/disability-permit-parking-locations/) · [Perth dataset](https://geohub-perth.opendata.arcgis.com/datasets/f0224db0c0784dd88fb5820676eced5f_0) · [Latrobe dataset](https://www.arcgis.com/home/item.html?id=15026e4348d94504b0e4c018d174f2fe)

```bash
pnpm exec vitest run tests/access/parking-availability.test.ts
pnpm type-check
```

Review before public rollout: keyboard and switch navigation, screen-reader status and focus, mobile/zoom, source attribution, expiry behaviour, denied and disabled writes, retry safety and absence of personal data in public responses. Check against WCAG 2.2 AA with disabled participants and assistive technology users. The new list works without a map provider or location permission. A user chooses whether to leave MapAble for an official portal or directions.

## Verification and handoff

The local Next.js smoke test covered a phone-width list, keyboard search, the 102-centre selector, regional pagination, the official Hobart link, the Brisbane API and distinct unknown states. Parking and existing Access provenance tests passed. The Prisma migration was exercised with synthetic PostgreSQL data. No public deployment or production database migration ran.
