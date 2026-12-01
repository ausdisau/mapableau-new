# Growth Engine migration plan

## Migration

- Directory: `prisma/migrations/20261201000000_growth_engine_v01`
- Schema models appended to `prisma/schema.prisma` (`growth_*` tables)
- Idempotent `CREATE TABLE IF NOT EXISTS` / enum guards

## Apply (non-production first)

```bash
pnpm db:migrate:deploy
pnpm db:generate
```

**Do not apply in production without accountable approval.**

## Rollback posture

- Forward-only migration; preferred rollback is flag-off.
- Dropping `growth_*` tables deletes audit history — dual confirmation required if ever needed.
- No participant or care FKs are introduced; Growth tables are isolated.

## Verification

1. `pnpm ci:migration-order` / `pnpm ci:migration-integrity` as applicable
2. Synthetic ingest with flags on in preview
3. Confirm `/dashboard/admin/growth` shows connection status without secrets
