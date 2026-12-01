# ADR-001 — MapAble Connect Conferencing v0.1

**Status:** Accepted for synthetic sandbox draft  
**Date:** 1 December 2026 (Australia/Sydney)  
**Canonical repository:** https://github.com/ausdisau/mapableau-new

## Context

Australian Disability Ltd needs a shared, accessibility-first conferencing subsystem for MapAble Healthcare, Mental Health, CareOS, Telecare, and future AD One applications. The repository already had telehealth scaffold adapters (`mock` / `jitsi` / stub `livekit`), Virtual Care Hub mode=`scaffold`, Communication Passport / AAC preferences, NextAuth as the sole session issuer, and MapAble Core authority + consent + audit layers.

Lane 1 “MapAble Connect” in `docs/strategy/OPERATING_LANES.md` means participant-controlled planning and coordination — not media conferencing. Naming the media product simply “Connect” would collide with that lane.

Media bits must not transit the Vercel application control plane. Future Australian self-hosted LiveKit should plug in through ProviderCloud entitlements without introducing a second identity issuer.

## Decision

1. Ship **MapAble Connect Conferencing** as a shared control-plane package under `lib/connect/`, `app/connect/`, `docs/connect/`, with feature flag `MAPABLE_CONNECT_CONFERENCING_ENABLED` (default `false`).
2. Keep **NextAuth** as the sole live MapAble session issuer. Do not introduce Clerk/AD.iD dual sessions for conferencing.
3. Define a supplier-neutral `ConferencingProvider` (`createRoom`, `issueAccessToken`, `terminateRoom`, `getCapabilities`). **LiveKit** is the first real adapter (`livekit-server-sdk` short-lived JWTs, 5–15 minutes). **Mock** is the accessible non-AI fallback when secrets are missing.
4. Reuse `TelehealthVideoRoom` / participants / events as the room source of truth; extend with Connect policy, waiting state, and hard-off recording/AI columns. Legacy `lib/telehealth/video/*` adapters delegate to Connect providers.
5. Separate **clinical**, **telecare**, and **community** session policy packs. Clinical automatic authority remains off (`automaticClinicalAuthorityEnabled: false`).
6. Session roles (`participant`, `practitioner`, `support_worker`, `interpreter`, `authorised_supporter`) are **room-scoped**; platform RBAC stays on `User` / `UserRoleAssignment`.
7. v0.1 delivers a **synthetic one-to-one sandbox only**. Recording, AI transcription, and external AI processing capabilities are permanently `false` in provider capabilities and refused if flags are flipped on a room row.
8. Agentic Nerve Centre may propose accessibility / turn-taking / AAC hints when enabled; proposals are never autonomous clinical actions, recording, surveillance, or device control.
9. ProviderCloud is documented as the future AU self-hosted LiveKit entitlement path (`providerRegion` metadata reserved). It is not a second IdP.
10. Do **not** merge or deploy to production without accountable approval.

## Consequences

- Positive: one media control plane for Healthcare / CareOS / Telecare; mock path works without LiveKit; authority/consent/audit reused; media plane stays off Vercel.
- Trade-off: Lane 1 “Connect” vs “Connect Conferencing” naming must stay explicit in UI and docs.
- Trade-off: process-local IP rate limits are not multi-instance safe until Upstash/Redis is approved.
- Follow-up (NO-GO until approved): live patient sessions, multi-party production rooms, recording enablement, AU self-hosted LiveKit cutover, WCAG conformance claims without disability-led review.

## Alternatives considered

- Evolve only `/telehealth` without a Connect namespace — rejected; shared subsystem needs a clear consumer API for multiple apps.
- Embed media proxying in Next.js API routes — rejected; violates control/media plane separation.
- Cloud TTS / AI transcription in v0.1 — rejected; defaults and policy require non-AI local TTS only.

## Rollback

1. Set `MAPABLE_CONNECT_CONFERENCING_ENABLED=false` (or unset).
2. Keep `TELEHEALTH_VIDEO_PROVIDER=mock`.
3. Hide `/connect/sandbox` (flag already returns disabled page / 404 APIs).
4. Revert the feature branch / close the draft PR if needed. Migration is additive; do not delete audit or chat rows on rollback.

## GO / NO-GO

| Gate | Required for production |
|------|-------------------------|
| Synthetic sandbox behind flag | GO for draft PR |
| LiveKit secrets in preview | OWNER_ACTION_REQUIRED if testing real media |
| Disability-led a11y review | NO-GO for WCAG conformance claims |
| Accountable approval to merge/deploy | NO-GO without human approval |
