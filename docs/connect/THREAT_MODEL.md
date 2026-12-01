# MapAble Connect Conferencing — Security threat model (v0.1)

**Status:** Draft for synthetic sandbox  
**Date:** 1 December 2026 (Australia/Sydney)  
**Scope:** Control plane (Next.js/Vercel) + LiveKit/mock media plane. Not a full clinical production attestation.

## Assets

| Asset | Sensitivity |
|-------|-------------|
| Session membership and roles | High |
| Short-lived media access tokens | High |
| In-session text / AAC messages | High (may contain health info later; sandbox is synthetic) |
| Consent / authority decisions | High |
| Audit events | Medium–High |
| LiveKit API key/secret | Critical |

## Threats and mitigations

| ID | Threat | Mitigation in v0.1 |
|----|--------|--------------------|
| T1 | Stolen or leaked room token used to join | Short TTL (5–15 min); tokens issued only to authorised session members; terminate clears reconnect hash |
| T2 | Room / session ID enumeration | Authenticated APIs; ownership check on GET; flag-gated 404 when disabled |
| T3 | Consent bypass to remain in room | Consent revoke terminates room and media; audit `connect.session.consent_revoked` |
| T4 | Privilege escalation via client-supplied role | Server derives membership; sandbox counterpart seat is explicit; platform RBAC separate from session role |
| T5 | Enabling recording / AI transcription | Provider capabilities hard-coded `false`; room columns default false; token path refuses if enabled |
| T6 | Cross-tenant join | Participant list + createdBy/subject checks; future live sessions require `evaluateAuthorityDecision` |
| T7 | Media eavesdropping on wire | LiveKit WebRTC + `e2eeRequired: true` metadata; mock has no media tracks |
| T8 | Token mint abuse / DoS | Process-local IP rate limits on token/admit/terminate (not multi-instance safe — see RATE_LIMITING.md) |
| T9 | Prompt/agent autonomy over clinical session | Nerve Centre assist returns proposals with `autonomous: false` only |
| T10 | Secret exfiltration via client | LiveKit API secret stays server-side; client receives join JWT only |
| T11 | Reconnect token theft | Stored hashed (`sha256`) server-side; raw token only in creator sessionStorage for sandbox |
| T12 | Confusion with production clinical care | UI and API notices; `sessionMode=synthetic_sandbox`; no live patient data |

## Explicitly out of scope for v0.1

- Formal IRAP / Essential Eight certification of the media plane
- Multi-region LiveKit federation
- Content scanning of chat for clinical codes
- Distributed rate limiting (document gap until Upstash approved)

## Residual risks

- In-memory rate limits can be bypassed across Vercel instances.
- Browser TTS may leak audio to the local environment (user device) — by design for participant-authored speech; no cloud TTS.
- Sandbox allows one authenticated user to occupy participant and counterpart seats for demo — must never ship as production multi-identity binding.
