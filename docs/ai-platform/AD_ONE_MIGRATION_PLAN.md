# AD One — Migration Plan

Non-prod first. Production automation remains disabled by default.

## Phase 0 — Docs + Convergence preflight (this PR)

- ADR-AD-ONE-001, dependency map, this plan.
- Agent implementation contract (advisory) via Convergence OS preflight evaluation.
- No production migration apply.

## Phase 1 — Platform orchestration absorb

- Promote queue/leases/heartbeat/handoffs/schedule-requests into `lib/ai/platform/orchestration/`.
- `lib/agent-runtime` becomes re-export shim.
- Fail-closed flags (`MAPABLE_AD_ONE_*` + retained runtime aliases).
- Durable kill ledger (process + persisted records when DB available).

## Phase 2 — Growth capability slice

- Seed `growth.*` / `evolution.*` / `development.cursor.preflight` capabilities (flags off).
- Synthetic analytics → content collaboration through platform worker.
- Metricool remains behind `lib/growth` adapters.

## Phase 3 — Unified admin

- Extend `/admin/ai/agents` with orchestration panel.
- `/dashboard/admin/agents` becomes compat view into AD One control centre.
- Keep `/dashboard/admin/growth` for brand/draft ops.

## Phase 4 — Retire shim (human approval required)

- Delete `lib/agent-runtime` implementation after callers migrated.
- Optionally promote `runtime_*` rows into platform task tables / extended `AgentRun` lifecycle.
- Do **not** retire CareOS adapter (`intelligence/network/agent-registry.ts`) without separate approval.

## Enablement order (non-prod)

1. Deploy schema/docs with all flags false.
2. Enable orchestration master with live execution off; force admin heartbeat.
3. Enable cron only after synthetic loop verified.
4. Live Metricool / live execution only after accountable human approval.

## Rollback

Flip flags off; emergency pause; env global AI kill. No participant data is written by growth slice.
