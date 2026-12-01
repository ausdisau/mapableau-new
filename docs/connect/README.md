# MapAble Connect Conferencing

**Status:** v0.1 synthetic sandbox (flag-gated)  
**Lane relationship:** Shared accessible consultation subsystem consumed by Lane 1 Connect, Healthcare, CareOS, Telecare, and future AD One apps. Distinct from Lane 1 planning/coordination surfaces (Communication Passport, Companion, journey planning).

## Scope (v0.1)

- Supplier-neutral conferencing provider interface with LiveKit as the first media adapter
- Mock / non-AI fallback when LiveKit secrets are absent
- Synthetic one-to-one consultation sandbox (no live patients, no real clinical records)
- Waiting room, visible identities, privacy controls, accessible reconnection
- Text channel, AAC quick phrases, participant-authored browser TTS
- Adjustable turn-taking, extended response times, communication repair prompts
- Clinical / telecare / community session policy packs
- Audit events, rate limits, consent acknowledgement / revocation → room termination
- Recording, AI transcription, and external AI processing **hard-off**

## Non-goals

- Production merge or deploy without accountable approval
- Autonomous clinical workflows
- Production recording or surveillance
- Remote physical-device control
- AD.iD dual-issuer cutover
- Multi-party production rooms (sandbox stays 1:1)

## Enable locally

```bash
MAPABLE_CONNECT_CONFERENCING_ENABLED=true
TELEHEALTH_VIDEO_PROVIDER=mock   # or livekit with LIVEKIT_* secrets
```

Open `/connect/sandbox` while signed in.

## Documents

- [ADR-001](./ADR-001-connect-conferencing-v01.md)
- [Threat model](./THREAT_MODEL.md)
- [Accessibility evaluation](./ACCESSIBILITY_EVALUATION.md)
- [Deployment runbook](./DEPLOYMENT_RUNBOOK.md)

## Key paths

| Area | Path |
|------|------|
| Provider interface | `lib/connect/provider/` |
| Session service | `lib/connect/session-service.ts` |
| Policies | `lib/connect/policy/session-policies.ts` |
| Sandbox scenarios | `lib/connect/sandbox/scenarios.ts` |
| APIs | `app/api/connect/` |
| UI | `app/connect/sandbox/`, `components/connect/` |
