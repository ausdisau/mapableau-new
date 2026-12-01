# OpenAI Agents API scheduled automations

Official capability (public beta): `client.beta.agents.automations.create` with `periodic` or `once` schedules, plus an `automations` tool agents can use in a session.

Docs: https://developers.openai.com/api/docs/guides/agents-api/sessions/automations

## MapAble v0.1 policy

- Adapter: `lib/agent-runtime/adapters/openai-automations.ts`
- Flag: `MAPABLE_AGENT_RUNTIME_OPENAI_AUTOMATIONS` (default false)
- Even when enabled, v0.1 performs **dry-run only** — no live automation writes from the adapter.
- `exposeAutomationsToolToLlm` is always `false`.
- Self-scheduling uses local `RuntimeScheduleRequest` + human approval, not model-held scheduler credentials.

## Why

Governance requires that agents must not independently modify scheduler permissions. Unrestricted schedule-creation credentials must not be exposed to language models.
