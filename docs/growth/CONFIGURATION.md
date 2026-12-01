# Growth Engine configuration

All flags default **false** / synthetic. Secrets belong in Vercel/runtime settings only — never in GitHub or public client bundles.

## Feature flags

| Variable | Default | Purpose |
|----------|---------|---------|
| `MAPABLE_GROWTH_ENABLED` | unset/false | Master enable |
| `MAPABLE_GROWTH_PROVIDER` | `synthetic` | `synthetic` \| `metricool_rest` \| `metricool_mcp` |
| `MAPABLE_GROWTH_CRON_ENABLED` | false | Allow daily/weekly cron handlers to run work |
| `MAPABLE_GROWTH_LIVE_PUBLISH` | false | Allow Metricool write after approval |
| `MAPABLE_GROWTH_AD_SPEND_ENABLED` | false | Paid media (blocked in v0.1 flows) |
| `MAPABLE_GROWTH_EMERGENCY_PAUSE` | false | Halt growth operations |
| `MAPABLE_GROWTH_BRAND_ALLOWLIST` | empty | Comma-separated Metricool `blogId`s |

## Secrets

| Variable | Used by |
|----------|---------|
| `METRICOOL_API_TOKEN` | REST (`X-Mc-Auth`) |
| `METRICOOL_USER_ID` | REST + MCP token mode |
| `METRICOOL_USER_TOKEN` | MCP token mode (assisted) |
| `ADMIN_CRON_SECRET` | Cron bearer for ingest / weekly-brief |

## Enablement order (manual)

1. Apply Prisma migration in a non-production environment.
2. Set `MAPABLE_GROWTH_ENABLED=true` and keep provider `synthetic`.
3. Verify `/dashboard/admin/growth` and synthetic ingest with `force=1`.
4. Add Metricool Advanced/Custom REST credentials; set provider `metricool_rest` and allowlist.
5. Enable `MAPABLE_GROWTH_CRON_ENABLED` for read-only ingest only.
6. Editorial approval required before setting `MAPABLE_GROWTH_LIVE_PUBLISH=true`.
7. Never enable ad spend without separate accountable approval.
