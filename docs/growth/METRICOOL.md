# Metricool integration notes

Official references:

- https://help.metricool.com/mcp-vs-api-access-what-is-the-difference-5y3ib
- https://help.metricool.com/how-to-connect-metricools-mcp-eqp9h
- https://help.metricool.com/basic-guide-for-api-integration-r97af
- https://app.metricool.com/resources/apidocs/index.html

## MCP vs REST

| | MCP | REST API |
|---|-----|----------|
| Plan | Any plan including Free | Advanced or Custom only |
| Auth | OAuth or `METRICOOL_USER_TOKEN` + `METRICOOL_USER_ID` | `X-Mc-Auth` + `userId` + `blogId` |
| Base | `https://ai.metricool.com/mcp` | `https://app.metricool.com/api` |
| Growth use | Assisted interactive workflows (Cursor, etc.) | Server ingest / optional schedule after approval |

MCP cannot manage Ads campaigns or expose Inbox comments. REST can export inbox comments.

## Confirmed REST surfaces wired in v0.1

- `GET /admin/simpleProfiles` — brand discovery
- `GET/POST /v2/scheduler/posts` (+ id paths, approvals) — planner / draft / schedule
- `/v2/analytics/` family and `/stats/` — probed; per-metric series marked `partial` until brand-specific mapping is verified

No guessed endpoints. Missing credentials yield synthetic fallback or honest `missing` / `unsupported` provenance — never fabricated success.

## Brand discovery

Do not create social accounts. Discover existing Metricool brands and connected channels dynamically; honour `MAPABLE_GROWTH_BRAND_ALLOWLIST`.
