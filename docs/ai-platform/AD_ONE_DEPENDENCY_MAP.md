# AD One — Dependency Map

## Module ownership

| Module | Owns | Must not own |
|--------|------|--------------|
| `lib/ai/platform/agents/` | Eight CareOS operational manifests | Growth/Evolution agent IDs |
| `lib/ai/platform/capabilities/` | Capability registry + seeds including growth/evolution/dev | Raw provider secrets |
| `lib/ai/platform/orchestration/` | Queue, leases, heartbeat, handoffs, schedule requests, durable kill, purpose budgets | Participant care execution |
| `lib/ai/platform/guardian/` | Privacy/purpose/zone routing | Marketing publish |
| `lib/ai/platform/actions/` | Governed Action Kernel | Metricool writes |
| `lib/ai/platform/human-review/` | Approval state contracts | Self-approval by agents |
| `lib/ai/agent-ops/` | Durable `AgentRun` persistence helpers | Cross-domain credential materialisation |
| `lib/growth/` | Brands, drafts, Metricool providers, privacy guards | Care participant records |
| `lib/agent-runtime/` | Compat re-exports only | New SoT logic |
| `lib/platform/convergence-os/` | Preflight contracts, merge advisory | Auto-merge / auto-migrate |
| `intelligence/orchestrator.ts` | LLM narrative helpers | Authority registry SoT |

## Runtime flow (Growth collaboration slice)

```mermaid
flowchart LR
  Cron[Authenticated_cron]
  HB[platform_heartbeat]
  Q[orchestration_queue]
  CapA[growth.analytics.cycle]
  Hand[authorised_handoff]
  CapC[growth.content.draft]
  Growth[lib_growth_synthetic]
  Sched[schedule_request_pending]
  Admin[unified_control_centre]

  Cron --> HB
  HB --> Q
  Q --> CapA
  CapA --> Growth
  CapA --> Hand
  Hand --> CapC
  CapC --> Growth
  CapC --> Sched
  Admin --> Q
  Admin --> Sched
```

## Cross-domain deny default

- `care` context / participant IDs must not enter `growth` / `evolution` capability inputs.
- Growth credentials (`METRICOOL_*`) must not appear in care connector handles or client bundles.
- Development capabilities may read Convergence preflight contracts only; never production deploy tokens.
