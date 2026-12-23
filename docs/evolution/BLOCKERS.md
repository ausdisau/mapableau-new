# MapAble Evolution v0.1 — Documented blockers

1. **Privacy review pending** — `MAPABLE_EVOLUTION_TELEMETRY_LIVE` must remain false.
2. **Autonomous production release disabled** — `MAPABLE_EVOLUTION_AUTONOMOUS_RELEASE=false`.
3. **GitHub rulesets / branch protection** — cannot be claimed configured via automation on personal-user ownership; owner must verify Settings → Rules (see `docs/operations/branch-protection.md`).
4. **Vercel production deploy permissions** — independently administered; Evolution agents must not receive production deploy tokens.
5. **Cursor CLI / draft PR secrets** — repair workflow dry-runs until `MAPABLE_EVOLUTION_REPAIR_ENABLED` and GH credentials are intentionally provisioned.
6. **Canonical port** — production SoR is `ausdisau/MapAble`; this PR does not auto-port or merge there.
7. **WCAG** — Playwright/axe coverage is necessary but insufficient to claim WCAG 2.2 AA conformance.
8. **Guardian production readiness** — Evolution maps into Guardian purposes; Guardian itself remains fail-closed / evidence-gated per existing governance docs.
