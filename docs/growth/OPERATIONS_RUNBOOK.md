# Growth Engine operations runbook

## Connect channels

1. In Metricool UI, confirm brands and social networks are already connected.
2. Do not create new social accounts from MapAble.
3. Set `MAPABLE_GROWTH_BRAND_ALLOWLIST` to the approved `blogId` values.
4. For assisted MCP: connect `https://ai.metricool.com/mcp` in Cursor Desktop (OAuth). Do not use MCP for unattended cron.

## Enable read-only ingestion

1. Confirm migration applied in the target environment.
2. `MAPABLE_GROWTH_ENABLED=true`
3. `MAPABLE_GROWTH_PROVIDER=synthetic` (or `metricool_rest` with credentials)
4. `MAPABLE_GROWTH_CRON_ENABLED=true`
5. Keep `MAPABLE_GROWTH_LIVE_PUBLISH=false`
6. Cron paths (UTC): `/api/admin/growth/ingest` daily `15 16 * * *`; weekly brief Monday `0 17 * * 1`
7. Manual: `POST /api/admin/growth/ingest?force=1` with admin session or `Authorization: Bearer $ADMIN_CRON_SECRET`

## Review drafts and approve

1. Open `/dashboard/admin/growth`
2. Review content queue, alt text, and claims
3. Editorial approve (binds content hash, brand, networks, schedule window)
4. Queue only after approval; editing invalidates approval
5. Existing Metricool schedules are never edited unless `authorisedMutation` is explicitly true

## Disable / pause

- Set `MAPABLE_GROWTH_EMERGENCY_PAUSE=true` for immediate halt
- Or set `MAPABLE_GROWTH_CRON_ENABLED=false` and `MAPABLE_GROWTH_LIVE_PUBLISH=false`
- Dashboard “Request emergency pause” records an audit event; env flip is still required

## Rollback

1. Disable all Growth flags.
2. Leave tables in place for audit (do not drop in production without dual confirmation).
3. Cron handlers return `{ skipped: true }` when disabled.
