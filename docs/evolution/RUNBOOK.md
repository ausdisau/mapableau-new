# MapAble Evolution — Operational Runbook

## Flags (fail-closed)

| Variable | Default | Meaning |
|----------|---------|---------|
| `MAPABLE_EVOLUTION_ENABLED` | false | Master switch |
| `MAPABLE_EVOLUTION_PAUSED` | false | Env kill switch |
| `MAPABLE_EVOLUTION_TELEMETRY_LIVE` | false | Real telemetry (privacy review required) |
| `MAPABLE_EVOLUTION_SYNTHETIC_ALLOWED` | true | Lab/synthetic events |
| `MAPABLE_EVOLUTION_INVESTIGATION_ENABLED` | false | Anomaly agent |
| `MAPABLE_EVOLUTION_REPAIR_ENABLED` | false | Draft patch jobs |
| `MAPABLE_EVOLUTION_AUTONOMOUS_RELEASE` | false | Must stay false for v0.1 |
| `ADMIN_CRON_SECRET` | — | Bearer for Vercel cron routes |

DB emergency pause: `POST /api/admin/evolution/pause` or Admin UI `/admin/evolution`.

## Jobs and primary triggers

| Job | Primary trigger | Endpoint / workflow |
|-----|-----------------|---------------------|
| Aggregate | Vercel cron hourly | `POST /api/admin/evolution/aggregate` |
| Investigate | Vercel cron hourly | `POST /api/admin/evolution/investigate` |
| A11y scan | Vercel cron 6h | `POST /api/admin/evolution/a11y-scan` |
| Consolidate | Vercel cron weekly | `POST /api/admin/evolution/consolidate` |
| Reconcile | Vercel cron hourly | `POST /api/admin/evolution/reconcile` |
| Repair | **GitHub Actions only** | `.github/workflows/evolution-repair.yml` |

Do not enable Cursor Automations for repair while GHA is primary.

## Synthetic seed

```bash
MAPABLE_EVOLUTION_ENABLED=true MAPABLE_EVOLUTION_SYNTHETIC_ALLOWED=true \
  pnpm tsx prisma/seed-evolution-synthetic.ts
```

## Privacy review gate

Before setting `MAPABLE_EVOLUTION_TELEMETRY_LIVE=true`:

1. Complete privacy review and record evidence.
2. Confirm consent purpose `experience_analytics` / Guardian mapping.
3. Confirm retention + k-anonymity thresholds.
4. Explicit written authorisation from accountable owner.

## Emergency shutdown

1. Admin UI → Emergency pause, or set `MAPABLE_EVOLUTION_PAUSED=true`.
2. Disable Vercel crons / set repair secret to false.
3. Close or convert any draft Evolution PRs as needed.
4. Document lesson in Evolution dashboard / `evolution_lessons`.

## Rollback / recovery

1. Keep Evolution flags false.
2. Revert Evolution PR if needed (does not require production deploy).
3. Purge expired telemetry via aggregate job or `retentionExpiresAt`.
4. Resume only after human sign-off.
