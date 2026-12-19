# NDIS evidence SDK

**Status:** Draft, December 2026 · **Code:** `lib/ndis/sdk/` · **Builds on:** [ADR-002](./NDIA_ADAPTER_SECURITY_ADR.md)

The SDK answers one question for the readiness ledger: what do we know about an NDIS fact, how sure are we, and where did it come from? It returns evidence, never decisions. It does not decide funding, eligibility, registration outcomes or a match.

There is no official NDIS SDK. NDIA API specifications are issued only after Digital Partnership Office onboarding, so the SDK's value shapes are MapAble's own, not NDIA schemas.

## Evidence shape

Every port returns `NdisEvidence<T>`:

| Field | Meaning |
| --- | --- |
| `source` | One of the sources below |
| `value` | MapAble-side value, or `null` when unknown |
| `state` | `confirmed`, `declared`, `unknown`, `conflict`, `stale` or `withdrawn` (Support Intelligence's states) |
| `observedAt` | When the source was read or the human check was made |
| `consentId` | The stored consent that allowed a participant-data read |
| `synthetic` | `true` for fixtures, which never reach a real participant |
| `note` | Plain-language reason shown beside the ledger entry |

`applyFreshness` turns confirmed or declared evidence older than the source's window into `stale`.

## Sources

| Source | Reached by | Participant data | Fresh for | State it can give today |
| --- | --- | --- | --- | --- |
| NDIA Plan API v4.0 | NDIA API (blocked) | Yes | 7 days | unknown |
| NDIA Budget API v4.0 | NDIA API (blocked) | Yes | 1 day | unknown |
| NDIA Determine Participant Plan v4.0 | NDIA API (blocked) | Yes | 7 days | unknown |
| NDIS Products v3.0 | NDIA API (blocked) | No | 30 days | unknown |
| My Provider endorsement | MapAble record | Yes | 7 days | declared |
| Commission Provider Register | Public search, recorded by a person | No | 30 days | confirmed as of the check |
| Commission register Part 3 (transitional SIL and digital platforms) | Public CSV | No | 7 days | confirmed as of the download |
| NDIS Worker Screening Database | Commission portal only | No | 30 days | confirmed by a recorded portal check; otherwise declared |
| Pricing schedule and support catalogue | Public files | No | 30 days | not yet wired |

Freshness windows are MapAble defaults, not NDIA rules. Review them with the safeguarding lead.

## Rules

1. **Consent first.** `requireConsent` wraps every NDIA adapter. Without a stored consent id, participant-data ports return `unknown` and call nothing.
2. **Fail closed.** The only NDIA adapter is `createBlockedNdiaAdapter`. It transmits nothing and explains why the answer is unknown.
3. **No defaults.** A missing value is `unknown`. PACE budget and pacing checks no longer invent figures.
4. **Synthetic stays synthetic.** Fixtures work only for ids starting `demo_`, never in production, and are flagged `synthetic`.
5. **Statuses as published.** Register helpers report what the Commission shows. Adverse statuses (Suspended, Revoked, Refused, Removed) send the provider to human review in Support Intelligence.

## Adding the NDIA adapter later

Only after the Digital Partnership Office issues the technical pack, cyber clearance is complete, and a human go/no-go is recorded:

1. Generate types from the NDIA-issued specifications in a new module.
2. Implement `NdiaPorts` against them, behind a new explicit flag.
3. Authenticate with an activated PRODA B2B device, never a client secret.
4. Keep `requireConsent` in front, and map NDIA responses into the existing value shapes.

## Retired

- `lib/ndis/proda-client.ts`: removed. It had no importers in the app.
- `server/ndis-api.ts` (legacy Replit server): network calls now throw `NDIA_AUTHORISED_TRANSPORT_NOT_IMPLEMENTED`.
