# ADR-AD-ONE-001 — Unified Agent Orchestration (AD One)

**Status:** Proposed (draft PR; production automation disabled)  
**Date:** 2026-12-01  
**Related:** #768, Growth Engine PR #769, Agent Runtime PR #770  
**Canonical SoT:** [AGENTIC_NERVE_CENTRE.md](./AGENTIC_NERVE_CENTRE.md)

## Context

MapAble currently has three adjacent planes:

1. **CareOS / Agentic Nerve Centre** — eight operational agents, capabilities, Guardian, action kernel, human review (`lib/ai/platform`).
2. **Growth Engine** — brand marketing, Metricool adapters, editorial drafts (`lib/growth`).
3. **Agent Runtime v0.1** — Evolution/Growth activation harness with leases and heartbeat (`lib/agent-runtime`) — a parallel control plane.

Requirement: consolidate CareOS, Evolution, Growth and future AD One capabilities into a **shared orchestration platform** without creating a second agent operating system.

## Decision

1. **One orchestration platform** — queue, leases, idempotency, retries, bounded self-scheduling, and durable kill-switch enforcement live under `lib/ai/platform/orchestration/` (absorbed from `lib/agent-runtime`).
2. **Eight CareOS agents unchanged** — `MAPABLE_OPERATIONAL_AGENT_IDS` remains the only care operational set; no ninth care agent in this ADR.
3. **Growth/Evolution as capabilities + durable workflows**, not new CareOS agents — capability keys such as `growth.analytics.cycle`, `growth.content.draft`, `evolution.seo.repair` with `DRAFT_ONLY` ceilings, marketing purpose scopes, and no participant consent paths.
4. **Domain partition** — `AgentPurposeDomain = care | growth | evolution | research | finance_ops | development` on capabilities, credentials, memory, and budgets; cross-domain reads default deny.
5. **`lib/agent-runtime` is a thin compat shim** — re-exports platform orchestration; deletion only after human approval.
6. **Metricool** stays supplier-neutral behind `lib/growth` providers; platform registers growth capabilities that call those adapters; agents never hold raw secrets.
7. **Cursor/GitHub** integrate only via Convergence OS preflight and restricted branch workflows — no auto-merge; no production merge credentials on agents.

## Non-negotiable safeguards

- No shared unrestricted agent credentials.
- No participant data in marketing systems.
- No autonomous care decisions, payments, or unapproved publication.
- No agent modification of its own permissions.
- No automatic production merging.
- No removal of existing safeguards or weakening of participant-controlled / non-AI pathways.
- Documented capability ≠ production-ready.

## Consequences

- Admin control centre converges on Nerve Centre (`/admin/ai/agents`) with orchestration visibility; Growth ops remain at `/dashboard/admin/growth`.
- Kill switches gain a durable ledger in addition to env/global fail-closed flags.
- Agent Runtime Prisma `runtime_*` tables remain transitional storage; SoT for new code is platform orchestration APIs.
- Production flags stay default **off**; no production migration apply without approval.

## Rollback

Disable `MAPABLE_AD_ONE_ORCHESTRATION_ENABLED` (and related orchestration flags). Compat shim continues to serve prior Agent Runtime callers. No CareOS agent IDs are altered.
