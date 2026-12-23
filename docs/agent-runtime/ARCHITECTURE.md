# AD Agent Runtime architecture

> **Compat / pending absorb (AD One):** Canonical orchestration SoT is now
> `lib/ai/platform/orchestration/` per [ADR-AD-ONE-001](../ai-platform/ADR-AD-ONE-001-unified-orchestration.md).
> This package remains a thin re-export shim until human-approved retirement.

Shared autonomous agent activation harness for MapAble Evolution and AD Growth.

## Trust boundaries

- Local Prisma/in-memory queue + leases are the v0.1 source of truth.
- Agents may **request** future activation; humans approve schedule requests.
- Agents cannot mutate scheduler permissions, protected objectives, execution limits, or governance policies.
- High-impact actions (publish, deploy, spend) require explicit human approval.
- Retrieved/external content is stored as `untrusted`.
- OpenAI Agents API automations are an optional managed adapter (default off) and never receive unrestricted schedule credentials via LLM tools.

## Components

| Path | Role |
|------|------|
| `lib/agent-runtime/` | Registry, lifecycle, queue/leases, heartbeat, governance, budget, agents |
| `app/api/admin/agent-runtime/` | Admin/cron HTTP surface |
| `app/dashboard/admin/agents/` | Accessible control centre |
| `prisma` `runtime_*` | Durable tables (migration `20261201120000_agent_runtime_v01`) |

## Growth Analytics vertical slice

1. Heartbeat/admin enqueues `growth.analytics_cycle` (idempotent per day).
2. Growth Analytics Agent reads aggregate metrics via `lib/growth` providers.
3. Forms a testable hypothesis; delegates to Content Agent (depth 1).
4. Content Agent writes an editorial draft (privacy-checked); no publish.
5. Analytics Agent creates a pending schedule request for outcome evaluation.
6. Returns to dormancy.

## Related

Growth Engine PR / issue #768. Care-mission platform registry remains separate.
