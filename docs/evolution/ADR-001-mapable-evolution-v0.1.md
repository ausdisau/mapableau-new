# ADR-001: MapAble Evolution v0.1

## Status

Accepted for draft implementation in `ausdisau/mapableau-new`. Production SoR remains `ausdisau/MapAble` (`apps/web`); this work ports later.

## Context

MapAble needs a bounded subsystem that discovers usability friction from privacy-filtered telemetry, investigates anomalies, and may prepare draft software patches — without autonomous production release, participant-record access, or parallel ethics planes.

## Decision

1. Implement Evolution as `lib/evolution/**` with fail-closed flags in `lib/config/evolution.ts`.
2. Restrict v0.1 vertical slice to MapAble Search.
3. Default live telemetry and autonomous release **off**; synthetic telemetry on for lab use.
4. Reuse Unified Care & Support Guardian for purpose/privacy/governance (Sovereign Ethical Guardian integration).
5. Use Vercel crons for aggregation/investigation/a11y/consolidate/reconcile; use **one** GitHub Actions workflow as the primary repair trigger (Cursor Automations disabled for repair to prevent duplicates).
6. Encode merge/deploy/migration/CI/budget self-modification prohibitions outside the model.
7. Admin dashboard at `/admin/evolution` with emergency pause.

## Consequences

- Positive: auditable, tenant-isolated, Search-scoped learning loop with human gates.
- Negative: dual-repo port required; rulesets/Vercel deploy permissions remain human-administered blockers.
- Neutral: automated a11y tests remain necessary but insufficient for WCAG claims.
