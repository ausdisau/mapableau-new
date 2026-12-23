# Port Evolution v0.1 to ausdisau/MapAble

Canonical destination: `apps/web` in https://github.com/ausdisau/MapAble

## Path remap

| mapableau-new | MapAble |
|---------------|---------|
| `lib/evolution/**` | `apps/web/lib/evolution/**` |
| `lib/config/evolution.ts` | `apps/web/lib/config/evolution.ts` |
| `app/admin/evolution/**` | `apps/web/app/admin/evolution/**` |
| `app/api/admin/evolution/**` | `apps/web/app/api/admin/evolution/**` |
| `tests/evolution/**` | `apps/web/tests/evolution/**` |
| `prisma/migrations/20261201010000_mapable_evolution_v0_1` | `apps/web/prisma/migrations/...` |
| `docs/evolution/**` | `apps/web/docs/evolution/**` |
| `.github/workflows/evolution-*.yml` | repo-root `.github/workflows/` (adjust working-directory to `apps/web`) |
| `vercel.json` cron entries | `apps/web/vercel.json` |

## Steps

1. Open PR against `ausdisau/MapAble` (do not merge mapableau-new to production as SoR).
2. Copy files with path remap; fix imports if monorepo aliases differ.
3. Run `pnpm --dir apps/web exec prisma migrate deploy` only in non-production first.
4. Wire Vercel project crons for MapAble production project separately.
5. Keep all Evolution flags false until privacy review on the production project.

## Do not

- Run parallel Evolution systems long-term in both repos.
- Enable autonomous release during port.
