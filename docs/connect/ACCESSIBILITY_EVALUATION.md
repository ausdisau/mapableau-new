# MapAble Connect Conferencing — Accessibility evaluation (v0.1)

**Status:** Evaluation plan + partial automated evidence  
**Date:** 1 December 2026 (Australia/Sydney)  
**Standard target:** WCAG 2.2 Level AA  
**Claim discipline:** Automated axe + keyboard checks are **necessary but not sufficient**. Do **not** claim WCAG conformance without disability-led manual AT review.

## Surfaces under evaluation

| Surface | Route |
|---------|-------|
| Scenario picker | `/connect/sandbox` |
| Waiting room | `/connect/sandbox/[sessionId]/waiting` |
| Consultation room | `/connect/sandbox/[sessionId]/room` |

## Acceptance criteria (from Accessible Communications Fabric epic)

- Semantic HTML; keyboard navigation; visible focus; 44×44px targets
- Screen-reader labels; live regions for dynamic status
- Zoom to 400%; reflow at 320px; contrast ≥ 4.5:1
- Reduced motion respect (no essential motion in v0.1 room)
- Switch-access friendly controls (no drag-only gestures)
- AAC-compatible text interfaces; voice-independent workflows
- Accessible reconnection path (button + status message)

## Evidence matrix

| ID | Check | Method | Evidence status |
|----|-------|--------|-----------------|
| C1 | Flag-off page is usable | Manual / Playwright | VERIFIED via unit + route shell when flag off |
| C2 | Scenario cards keyboard operable | Manual | OWNER_ACTION_REQUIRED (human AT) |
| C3 | Waiting room consent / admit / revoke | Keyboard + SR | OWNER_ACTION_REQUIRED |
| C4 | Live region announces status | Code review (`role="status"` / `aria-live`) | VERIFIED in components |
| C5 | AAC phrases as buttons ≥44px | Code + axe | PARTIAL (Playwright axe smoke) |
| C6 | Text channel labelled | Code | VERIFIED (`htmlFor` / `sr-only`) |
| C7 | Turn-taking inputs labelled | Code | VERIFIED |
| C8 | Reconnect alert + button | Code + scenario | VERIFIED in low-bandwidth scenario |
| C9 | Low bandwidth / mock non-AV path | Synthetic scenario | VERIFIED (mock provider) |
| C10 | Connection failure drill | Simulate disconnect | VERIFIED in UI control |
| C11 | Switch access | Manual | OWNER_ACTION_REQUIRED |
| C12 | NVDA / VoiceOver pass | Manual disability-led | OWNER_ACTION_REQUIRED |
| C13 | axe `wcag22aa` smoke | Playwright | See `tests/a11y/connect-sandbox.spec.ts` |

## Automated tests

```bash
MAPABLE_CONNECT_CONFERENCING_ENABLED=true pnpm exec playwright test tests/a11y/connect-sandbox.spec.ts
```

## Residual gaps

- No disability-led review yet — **NO-GO** for public WCAG conformance claims.
- LiveKit real media overlays not axe-tested in this environment without LiveKit secrets (`OWNER_ACTION_REQUIRED`).
- Browser TTS quality varies by OS/voice pack — provide text fallback always (messages remain visible).
