# Agent Runtime migration plan

## Migration

- `prisma/migrations/20261201120000_agent_runtime_v01`
- Tables: `runtime_agents`, `runtime_objectives`, `runtime_agent_memories`, `runtime_reflections`, `runtime_jobs`, `runtime_leases`, `runtime_schedule_requests`, `runtime_audit_events`, `runtime_budget_ledger`, `runtime_outbox_events`

## Apply (non-production first)

```bash
pnpm db:migrate:deploy
pnpm db:generate
```

**Do not apply in production without accountable approval.**

## Note

v0.1 execution path uses an in-process durable store for the control plane and tests. Prisma tables provide the persistence schema for subsequent promotion. Flags remain fail-closed either way.
