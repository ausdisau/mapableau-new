# MapAble AI Platform — Current State

Positioning: *An evidence-aware, participant-controlled copilot for complete disability-support journeys.*

## On main (foundation registry)

| Capability key | Backend | Maturity | Flag default |
|---|---|---|---|
| search.nl_interpreter | hybrid | production_supported | on when keys present |
| search.access_needs_interpreter | hybrid | production_supported | on with interpreter |
| provider_finder.reply_generator | model_backed | controlled_pilot | SEARCH_AGENT off |
| agent.disability_services | model_backed | experimental | off |
| agent.booking_services | model_backed | experimental | off |
| case.deterministic_engine | deterministic | deterministic | case AI on, autorun off |
| case.extractive_summary | deterministic | deterministic | case AI |
| billing.copilot | deterministic | deterministic | on |
| matching.care_rules | deterministic | deterministic | on |
| matching.ai_overlay | deterministic | experimental | AI_MATCHING off |
| accesscast.forecast | deterministic | synthetic_only | off |
| access_intelligence_next.preflight | deterministic | synthetic_only | off |
| mission.copilot | deterministic | controlled_pilot | MAPABLE_MISSION_COPILOT off |
| case.copilot | deterministic | controlled_pilot | MAPABLE_CASE_COPILOT off |
| billing.evidence_copilot | deterministic | controlled_pilot | MAPABLE_BILLING_EVIDENCE_COPILOT off |
| intake.document_classify | deterministic | synthetic_only | MAPABLE_AI_INTAKE off |
| intake.field_extract | deterministic | synthetic_only | MAPABLE_AI_INTAKE off |
| mission.evidence_graph | deterministic | controlled_pilot | MAPABLE_MISSION_GRAPH off |
| mission.semantic_retrieval | deterministic | controlled_pilot | MAPABLE_SEMANTIC_RETRIEVAL off |
| edge.visit_pack_summary | deterministic | controlled_pilot | MAPABLE_EDGE_AI off |
| edge.what_changed_explain | deterministic | controlled_pilot | MAPABLE_EDGE_AI off |
| agent.aura_harness | deterministic | experimental | MAPABLE_AURA_HARNESS off |
| agent.aura_recognise | deterministic | experimental | rides AURA harness flag |
| understanding.contextual | model_backed | experimental | MAPABLE_UNDERSTANDING off |
| navigator.provider_search.interpret | hybrid | experimental | MAPABLE_NAVIGATOR_PILOT_ENABLED off |
| navigator.provider_search.reply | model_backed | experimental | MAPABLE_NAVIGATOR_PILOT_MODEL_ASSISTED off |
| navigator.provider_search.match | deterministic | experimental | MAPABLE_NAVIGATOR_PILOT_ENABLED (+ MATCHING) off |
| navigator.provider_search.draft_service_request | deterministic | experimental | MAPABLE_NAVIGATOR_PILOT_ENVELOPES off |
| navigator.provider_search.escalate | deterministic | experimental | MAPABLE_NAVIGATOR_PILOT_ENABLED off |

### Relational Intelligence (registered, not live)

All relational keys default **false**. Production enablement remains blocked until Phase 08 GO.

| Capability key | Backend | Maturity | Flag default |
|---|---|---|---|
| relational.interpret | hybrid | experimental | MAPABLE_RELATIONAL_INTELLIGENCE_ENABLED off |
| relational.clarify | model_backed | experimental | MAPABLE_RELATIONAL_INTELLIGENCE_MODEL_ASSISTED off |
| relational.explain | deterministic | experimental | MAPABLE_RELATIONAL_INTELLIGENCE_ENABLED off |
| relational.draft | deterministic | experimental | MAPABLE_RELATIONAL_INTELLIGENCE_DRAFT off |
| access.search.read | deterministic | experimental | MAPABLE_RELATIONAL_INTELLIGENCE_ACCESS_SEARCH off |
| human.help.request | deterministic | experimental | MAPABLE_RELATIONAL_INTELLIGENCE_HUMAN_HELP off |

Communication Passport SoT for relational UX: `lib/support/communication-passport` (see `lib/ai/relational/communication-passport.ts`).
Provider Finder chat now routes through `assertProviderFinderChatAllowed` (deterministic fallback when `SEARCH_AGENT_ENABLED` off).

Navigator pilot surfaces (Decision Passport, governed memory, matching) also require
`MAPABLE_NAVIGATOR_PILOT_PASSPORT` / `_MEMORY` / `_MATCHING` (all default false).
See [NAVIGATOR_ASSURANCE.md](./NAVIGATOR_ASSURANCE.md).

## Agentic Nerve Centre (foundation consolidation)

Canonical operational agent registry: `lib/ai/platform/agents/` (exactly eight operational
agents). CareOS `selectCareOSAgentNetwork` is a deprecated compatibility adapter.
Safeguarding is a human escalation gate (not an operational agent). Robotics remains
research-only and is excluded from the operational registry.

This consolidation does **not** expand AI operational authority, enable autonomous writes,
or change public production claims. See [AGENTIC_NERVE_CENTRE.md](./AGENTIC_NERVE_CENTRE.md).

Admin: `/admin/ai/agents`. APIs (admin): `GET /api/ai/agents`, `GET /api/ai/agents/:id`,
`POST /api/ai/agents/activation-preview` (read-only preview).

## Mission Runtime (Prompt 01 — not production-live)

Participant-facing cross-domain mission planning when `MAPABLE_AGENTIC_NERVE_CENTRE_ENABLED=true`.
Implementation: `lib/ai/platform/missions/`. My MapAble integration via Life Intent **Build mission**.
See [MISSION_RUNTIME.md](./MISSION_RUNTIME.md).

| Surface | Status |
|---------|--------|
| Mission APIs | Implemented, flag-gated |
| My MapAble Mission View | Implemented, flag-gated |
| Durable mission persistence | Deferred (in-memory store; Prompt 02A if required) |
| Action proposal execution | Prompt 02 Governed Action Kernel (flag-gated) |

## Governed Action Kernel (Prompt 02 — not production-live)

Approval-bound execution for Phase 02 request/communication/preference actions when
`MAPABLE_ACTION_KERNEL_ENABLED=true`. Implementation: `lib/ai/platform/actions/`.
My MapAble Action Review via Mission View. See [GOVERNED_ACTION_KERNEL.md](./GOVERNED_ACTION_KERNEL.md).

| Surface | Status |
|---------|--------|
| Action proposal / approve / reject / execute APIs | Implemented, flag-gated |
| Approval binding + replay/idempotency | Implemented (in-memory; Prompt 02A for durable) |
| Domain adapters (care, transport, messaging, preference, coordination) | Implemented |
| Authority expansion | None |

## Adaptive Recovery Engine (Prompt 03 — not production-live)

Automatic reassessment without automatic redecision when
`MAPABLE_ADAPTIVE_RECOVERY_ENABLED=true`. Implementation: `lib/ai/platform/recovery/`.
See [ADAPTIVE_RECOVERY_ENGINE.md](./ADAPTIVE_RECOVERY_ENGINE.md).

| Surface | Status |
|---------|--------|
| Event / reassess / recovery APIs | Implemented, flag-gated |
| My MapAble recovery sections | Implemented, flag-gated |
| Action Kernel proposal prep on select | Integrated (no auto-execute) |
| Durable event/version persistence | Deferred (in-memory; Prompt 03A if required) |

## Mission Watch (Prompt 06 — not production-live)

Proactive notice → reassess → explain → recommend when
`MAPABLE_MISSION_WATCH_ENABLED=true`. Implementation: `lib/ai/platform/mission-watch/`.
See [MISSION_WATCH.md](./MISSION_WATCH.md). Feeds Prompt 03 Recovery; never executes actions.

| Surface | Status |
|---------|--------|
| Watch / tick / snooze / disable APIs | Implemented, flag-gated |
| My MapAble watch sections | Implemented, flag-gated |
| In-app alerts only | Enforced (no email/SMS writes) |
| Durable watch persistence | Deferred (in-memory; Prompt 06A if required) |
| Authority expansion | None |


## Context Fabric + Temporal Event Bus (Prompt 04 — not production-live)

Provenance-aware operational context perception when
`MAPABLE_CONTEXT_FABRIC_ENABLED=true`. Implementation: `lib/ai/platform/context-fabric/`.
See [CONTEXT_FABRIC.md](./CONTEXT_FABRIC.md).

| Surface | Status |
|---------|--------|
| Context record + domain event bus | Implemented, flag-gated |
| Mission context query + selective routing | Implemented, flag-gated |
| Mission Runtime / Recovery light wiring | Implemented when flags on |
| Durable context/event persistence | Deferred (in-memory; Prompt 04A if required) |
| Authority expansion | None |

## Participant Agency Memory (Prompt 05 — not production-live)

Long-term participant-controlled preferences and decisions when
`MAPABLE_AGENCY_MEMORY_ENABLED=true`. Implementation: `lib/ai/platform/agency-memory/`.
Context Fabric scoped injection requires `MAPABLE_AGENCY_MEMORY_MODEL_CONTEXT_ENABLED`.
See [AGENCY_MEMORY.md](./AGENCY_MEMORY.md) and [CONTEXT_FABRIC.md](./CONTEXT_FABRIC.md).

| Surface | Status |
|---------|--------|
| Agency Memory APIs | Implemented, flag-gated |
| My MapAble Preferences UI | Implemented, flag-gated |
| Preference / decision graph | Explicit edges only (in-memory) |
| Action Kernel preference bridge | Dual-writes CareOS + Agency Memory |
| Durable Prisma persistence | Deferred (Prompt 05A if required) |
| Authority expansion | None |

## Governed Connector Gateway (Prompt 09 — not production-live)

Governed boundary for external systems when
`MAPABLE_CONNECTOR_GATEWAY_ENABLED=true`. Implementation:
`lib/ai/platform/connector-gateway/`. See [CONNECTOR_GATEWAY.md](./CONNECTOR_GATEWAY.md).

| Surface | Status |
|---------|--------|
| Read/write policy + opaque credentials | Implemented, flag-gated |
| Adapters (Stripe, email, messaging, maps, GAIS, calendar, NDIA) | Thin wrappers / stubs; honest maturity labels |
| Injection quarantine + bounded retry / circuit breaker | Implemented (in-memory) |
| Durable health/idempotency store | Deferred (Prompt 09A if required) |
| Authority expansion / production flags | None |

## Advanced AI Expansion train (≤ 3)

1. Evidence Intake contracts (`lib/ai/platform/intake/`)
2. Mission Evidence Graph + hybrid retrieval
3. Companion Edge AI broker + ProcessingReceipt

See [ADVANCED_MERGE_TRAIN.md](./ADVANCED_MERGE_TRAIN.md) and [INTAKE.md](./INTAKE.md).

## Unified Care & Support Guardian (Phase 0–2 — flags off)

Deterministic privacy / purpose / processing-zone control plane at
`lib/ai/platform/guardian/`. Distinct from deferred AURA Agent OS “Guardian”.
See [UNIFIED_GUARDIAN.md](./UNIFIED_GUARDIAN.md). All `MAPABLE_GUARDIAN_*` default false.
Not production ready; no claim of NDIS/APP/ISO compliance.

## Still deferred (follow-on checkpoint)

AURA Agent OS mega-branches (`lib/aura/`), VisionAccess multimodal, Quality & Safeguards Copilot, Continuity Copilot, live OCR, embeddings, computer-use.

The in-process **AURA Agentic Risk Harness** (`lib/aura-harness/`) is separate from deferred Agent OS — see [AURA_HARNESS.md](./AURA_HARNESS.md).

**Registry honesty gap (Prompt 0):** Previously `agent.aura_harness` / `agent.aura_recognise` appeared in this table but were absent from `seed.ts`. Phase 1 of the Navigator governed pilot registers those keys plus `navigator.provider_search.*`, with an ARC sidecar (classification only — no runtime authority). See [NAVIGATOR_GOVERNED_PILOT_PHASE_0.md](./NAVIGATOR_GOVERNED_PILOT_PHASE_0.md).

### CareGPT (design only)

| Capability key | Backend | Maturity | Flag default |
|---|---|---|---|
| care.gpt (planned) | hybrid | controlled_pilot | `MAPABLE_CARE_GPT_ENABLED` off — **not registered / not implemented** |

Participant-facing Care conversational surface at `/care/gpt` (planned). Orchestrates Care APIs, Co-Pilot drafts, and care agents; never silent book/assign/bill. Spec: [docs/modules/caregpt.md](../modules/caregpt.md).

### Virtual Persona / AURA × MAIRA Care & Support Perceptual Frame (contracts only)

| Capability key | Backend | Maturity | Flag default |
|---|---|---|---|
| virtual_persona.care_support_perceptual_frame (planned) | deterministic contracts | synthetic_only | **not registered / no runtime flag** |

Schema and synthetic fixtures live under [`perceptual-frame/`](./perceptual-frame/). MAIRA Structured Outputs are proposal-only (`actionAuthority: "none"`). No routes, model calls, Prisma migrations, or production enablement. P00 reconciliation: [`VIRTUAL_PERSONA_P00_RECONCILIATION.md`](./VIRTUAL_PERSONA_P00_RECONCILIATION.md). Shadow retrieval (MapAble PR #22) remains **blocked** pending a narrow freeze waiver and consent/authority/stop corrections.

### Virtual Persona text-first UI (P02 synthetic)

| Capability key | Backend | Maturity | Flag default |
|---|---|---|---|
| virtual_persona.text_first_ui | deterministic fixtures | synthetic_only | `MAPABLE_VIRTUAL_PERSONA_UI` off — **not a live model** |

Route `/virtual-persona` mounts an accessible workspace only when the flag is exact `true`. No ParticipantRAG/ProviderRAG, no AgentRun execution, `actionAuthority: "none"`. Docs: [`virtual-persona/P02_ACCESSIBLE_TEXT_FIRST.md`](./virtual-persona/P02_ACCESSIBLE_TEXT_FIRST.md). P01 policy PEP is **not** implemented on this branch—do not integrate protected retrieval here.

## Claim honesty

All ConvergenceOS public claims remain `publicClaimAllowed: false`. `MAPABLE_AI_PUBLIC_CLAIM_ENABLED` defaults false.
