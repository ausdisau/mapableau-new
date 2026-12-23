# Agent Implementation Contract: ad-one-orchestration-v01

**Status:** ready_for_human_review (evaluated locally; DB persistence optional)  
**Release mode:** audit  
**Migrations permitted:** no (production apply forbidden)  
**Authority ceiling:** DRAFT_ONLY  

## Objective

Absorb Agent Runtime control-plane primitives into the Agentic Nerve Centre as AD One unified orchestration; demonstrate synthetic Growth analytics → content collaboration through platform capabilities without adding CareOS agents or enabling production automation.

## Non-goals

- Ninth CareOS operational agent
- Live Metricool publish / ad spend
- Automatic GitHub merges
- Retiring CareOS adapter or participant safeguards
- Unattended OpenAI automations with schedule credentials on LLMs

## Canonical models / reuse

- `lib/ai/platform/agents` (eight agents unchanged)
- `lib/ai/platform/capabilities`
- `lib/ai/platform/policies/kill-switches`
- `lib/ai/platform/human-review`
- `lib/growth` providers (synthetic default)
- `lib/platform/convergence-os/agent/preflight`

## Prohibited new concepts

- Parallel agent OS / second authority taxonomy
- Shared unrestricted credentials
- Participant data in marketing paths
- Agent self-approval of permissions or schedules

## Allowed paths

- `lib/ai/platform/**`
- `docs/ai-platform/**`
- `lib/agent-runtime/**` (shim only)
- `app/admin/ai/**`
- `app/dashboard/admin/agents/**`
- `components/agent-runtime/**` / `components/ai-platform/**`
- `tests/ai-platform/**`
- `tests/security/**` (AD One / runtime)

## Protected paths

- `prisma/schema.prisma` (prod apply)
- `.github/workflows/`
- `lib/billing/core/`
- Care participant mission write paths
- Safeguarding / payment execution

## Tests required

- Architecture dependency (platform SoT)
- Cross-domain privacy
- Lease reclaim / idempotency concurrency
- Accessibility control centre
- CareOS agent registry / mission-runtime regression

## Rollback

Disable AD One / orchestration flags; retain compat shim; no CareOS ID changes.

## Stop / escalate conditions (preflight answers)

- canonicalDomains: `ai-platform + growth (marketing) — clear ownership`
- equivalentOpenPr: no (this PR absorbs #770 control plane into platform)
- duplicateModel: no
- migrationOrderUnresolved: no (non-prod; migrationsPermitted false for prod)
- authorityExpansion: no
- sensitivePathway: no
- privacyClassUnclear: no
- productionClaimChange: no
- evaluationCoverageDeclared: true

---

AI may draft. Humans approve. GitHub/CI execute. No auto-merge.
