# ACIS /acis release candidate — 14 December 2026

## Evidence and scope
Target https://mapable.com.au/acis. The Vercel alias was inspected and resolves to the mapableau deployment dpl_7WzbqKNN9EFmE2y7253W1sts8dny, ausdisau/mapableau-new commit 1eddc6bcdbb653761d0e0868bc7d94c3f4102f71 on cursor/login-access-intent-7861. That branch is four commits ahead of legacy main, including authentication changes. Canonical ausdisau/MapAble is a separate consolidation target. Do not discard the deployed authentication changes.

Additive default-off, protected, read-only synthetic pilot route and policy tests. The local AgentShield v0.3 package was rerun on 14 December with 129 passing tests; those do NOT test this new Next.js route. This candidate does not integrate the broker, migrate a database, call a model, run Daybreak, modify account permissions or execute defensive actions. No participant data, live threat intelligence, new dependencies, cron jobs or API endpoints.

## Release gates and rollback
- MAPABLE_ACIS_PILOT_ENABLED must be exactly true; default off.
- MAPABLE_ACIS_PILOT_OPERATOR_IDS must contain exact existing individually authorised platform administrator user IDs. Never email-match, permit wildcards or publish IDs. Resolve the existing server-side session and require mapable_admin primary role on each request.
- Disabled flag, missing identity, identity lookup failure, missing role or absent allowlist entry return not-found. Maintain server authorization regardless of edge middleware.
- Keep these variables unset in production until protected preview, independent review and release approval. Verify no-store/private caching, indexing protections, non-admin and revoked-session access, direct/RSC/prefetch access and fail-closed identity errors. Assess existing shared root-layout analytics before adding operational data.
- Run pnpm exec vitest run tests/security/acis-pilot-policy.test.ts, type-check, lint, build and existing authentication regressions. Add hosted route checks and manual keyboard, screen reader, switch, AAC and zoom/reflow testing. No independent WCAG 2.2 AA claim.
- Promote only a tested revision. Preserve the prior alias/deployment for rollback. Disable the gate, revert the additive commit or restore the previously verified deployment as appropriate. Reverify participant login, care, transport and support. No DNS change needed.

## Full ACIS integration gates
1. Verify Core authority, AD.iD explicit identity binding, workload identities and independent reviewer roles.
2. Verify dedicated synthetic PostgreSQL environment with isolation, restricted roles, RLS, transactions, approval races, audit retention and recovery. No participant production data cloning.
3. Port AgentShield gateway and monitoring to supported OpenAI/MCP integrations. Bounded tools, deterministic authorisation, separate ingress telemetry and no arbitrary command execution.
4. Import authorised Daybreak evidence with provenance, tenant and revision. Synthetic closure never changes actual findings.
5. Connect reviewed read-only defensive telemetry, then separately approved reversible managed-asset containment. No malware, retaliation, third-party disruption or autonomous policy promotion.
6. Independent security, privacy, accessibility and participant-continuity assurance. No live execution before documented approval and regression evidence.
7. Reconcile reviewed integration into canonical ausdisau/MapAble. Avoid competing authorisation systems.

GO: draft review of a default-off synthetic pilot. NO-GO: production promotion or live ACIS actions until applicable gates are evidenced. No claim of a complete ACIS installation.
