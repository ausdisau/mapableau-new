# MapAble Connect Conferencing — Deployment runbook (v0.1)

**Status:** Preview / sandbox only  
**Date:** 1 December 2026 (Australia/Sydney)  
**Hard rule:** Do **not** merge to production or enable production flags without accountable human approval.

## Preconditions

| Check | Evidence status |
|-------|-----------------|
| Draft PR reviewed | OWNER_ACTION_REQUIRED |
| Neon migration applied on target env | OWNER_ACTION_REQUIRED |
| `MAPABLE_CONNECT_CONFERENCING_ENABLED` default false in production | VERIFIED in code / `.env.example` |
| LiveKit secrets present only if testing real media | OWNER_ACTION_REQUIRED |

## Environment variables

| Variable | Default | Notes |
|----------|---------|-------|
| `MAPABLE_CONNECT_CONFERENCING_ENABLED` | `false` | Master switch |
| `TELEHEALTH_VIDEO_PROVIDER` | `mock` | `livekit` for real media plane |
| `LIVEKIT_URL` | unset | Required for livekit |
| `LIVEKIT_API_KEY` | unset | Required for livekit |
| `LIVEKIT_API_SECRET` | unset | Required for livekit |
| `MAPABLE_AGENTIC_NERVE_CENTRE_ENABLED` | `false` | Optional assist proposals only |

## Preview enablement

1. Apply migration `20261201053122_connect_conferencing_v01` via `pnpm db:migrate:deploy` on the preview database.
2. Set preview env: `MAPABLE_CONNECT_CONFERENCING_ENABLED=true`, `TELEHEALTH_VIDEO_PROVIDER=mock`.
3. Sign in and open `/connect/sandbox`.
4. Run a synthetic scenario end-to-end (waiting → admit → room → terminate).
5. Optional: set LiveKit secrets + `TELEHEALTH_VIDEO_PROVIDER=livekit` for real A/V. If secrets are missing, adapter falls back to mock automatically.

## Health checks

- Control plane: existing `/api/health/live` and `/api/health/ready`
- Feature probe: `GET /api/connect/scenarios` returns 404 when flag off; 200 when on + authenticated

## Rollback

1. Set `MAPABLE_CONNECT_CONFERENCING_ENABLED=false` on the deployment.
2. Confirm `/connect/sandbox` shows disabled page and APIs return 404.
3. Leave migration in place (additive). Do not drop `ConnectSessionChatMessage` or audit rows.
4. Revert `TELEHEALTH_VIDEO_PROVIDER` to `mock` if LiveKit misbehaves.

## GO / NO-GO for production

| Gate | Result |
|------|--------|
| Synthetic-only claim in UI | Required |
| Recording / AI remain off | Required |
| Accountable approval recorded | Required — **NO-GO** without it |
| Disability-led a11y sign-off | Required before WCAG claims |
| Distributed rate limiting | Recommended before sensitive production traffic |

## Incident notes

- If tokens leak: terminate session, rotate LiveKit API secret, invalidate preview.
- If consent revoke fails to end media: call LiveKit room delete via provider `terminateRoom` and set room `waitingState=terminated` manually with audit.
