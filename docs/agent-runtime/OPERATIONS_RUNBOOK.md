# Agent Runtime operations runbook

## Defaults

All flags off. Heartbeat cron returns skipped until enabled.

## Enablement order (non-production)

1. Apply Prisma migration `20261201120000_agent_runtime_v01`.
2. `MAPABLE_AGENT_RUNTIME_ENABLED=true`
3. Keep `MAPABLE_AGENT_RUNTIME_LIVE_EXECUTION=false` until ready.
4. Exercise `/dashboard/admin/agents` and `POST /api/admin/agent-runtime/heartbeat?force=1` with admin auth.
5. Enable `MAPABLE_AGENT_RUNTIME_CRON_ENABLED=true` for scheduled heartbeats.
6. Enable `MAPABLE_AGENT_RUNTIME_LIVE_EXECUTION=true` only after review.
7. Leave `MAPABLE_AGENT_RUNTIME_OPENAI_AUTOMATIONS=false` unless separately approved.

## Emergency pause / cancel

- UI: Emergency pause on `/dashboard/admin/agents`
- Env: `MAPABLE_AGENT_RUNTIME_EMERGENCY_PAUSE=true`
- Cancel individual jobs via UI or `POST /api/admin/agent-runtime/cancel`

## Schedule requests

Agents create pending requests only. Humans approve/reject. Agents cannot self-approve.

## Rollback

Disable all `MAPABLE_AGENT_RUNTIME_*` flags. Leave tables for audit.
