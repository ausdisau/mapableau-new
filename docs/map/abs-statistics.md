# ABS statistics on MapAble

The public Accessibility Map links to `/accessibility-map/statistics`. The website and the MapAble Places Expo prototype read the same server-side implementation. The server sends public dataset selectors to the Australian Bureau of Statistics. It has no ABS API key, database dependency or requirement for a ChatGPT installation.

## Census comparison

`GET /api/abs/census?areas=10750,16350` compares Blacktown and Penrith. The form supports twelve Western Sydney council areas. The underlying table is ABS 2021 Census G18, local government areas on 2021 boundaries, version 1.0.0. The numerator is published ASSNP code 1 and the denominator is the published total for all persons and ages, including unstated responses. Missing counts stay missing. The population share uses the published cells directly.

`source_mode=prefer_live` tries ABS first. If the service is unreachable, refuses access or returns a supported temporary error, covered requests can use the bundled public responses. `live_only` requires a fresh response. `saved_only` reads the dated copy. Each response carries its original source URL, retrieval date and mode. A filtered saved slice also includes the exact requested URL and the original file digest. The catalogue and the all-persons/all-ages G18 extract are available offline at the server. Uncovered requests return an explicit error.

## Catalogue and connector

Open `/accessibility-map/statistics/catalogue` to search for a different dataset, inspect its ordered dimensions, look up codes or retrieve paginated observations. The JSON interface lists its tools at `GET /api/abs`. Each of the six operations can be called with `GET /api/abs/{operation}` and named query parameters as specified by that index. Send an SDMX key with a literal plus encoded as `%2B` when constructing a URL by hand. The same six read-only tools support MCP discovery, listing and calls at `POST /api/abs`. Requests are bounded by size, duration and result count. The server contacts only the configured official ABS origin.

The Expo Places screen exposes the comparison under “Compare assistance needs by council”. Set the existing public `EXPO_PUBLIC_MAPABLE_API_URL` to your MapAble origin for on-demand native reads. In offline demo mode a link opens the selected comparison on the production website. A separate Expo Web origin can be permitted with the existing `MAPABLE_PLACES_EXPO_ORIGIN` setting. The interaction transmits only the council codes. No device location, local journal or account is needed.

## Verification and sources

Run `pnpm exec vitest run tests/abs-statistics.test.ts` and the Places prototype checks. `python3 scripts/refresh-abs-snapshot.py` refreshes the public source bundle after verifying the Census selection. Refreshes are manual and carry the actual retrieval timestamp.

Data © Commonwealth of Australia, Australian Bureau of Statistics, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Census comparisons filter published rows and calculate shares. [Census dictionary](https://www.abs.gov.au/census/guide-census-data/census-dictionary/2021/variables-topic/disability-and-carers/core-activity-need-assistance-assnp) · [Data API guide](https://www.abs.gov.au/statistics/application-programming-interfaces-apis/data-api-user-guide) · [OpenAPI source](https://raw.githubusercontent.com/apigovau/api-descriptions/master/abs/DataAPI.openapi.yaml).
