# Care matching and scheduling

Participant-led matching and scheduling for MapAble Care. It puts into code the
"Make the facts trustworthy" ideas and the first slice from *MapAble Care and
Support Intelligence* (27 Nov 2026).

**Rule:** intelligence informs, the person decides, deterministic services
enforce. This module never assigns a worker, ranks people with a hidden score,
judges funding or eligibility, or gives clinical advice. Authority ceiling: L2
(recommend). The commitment is simulated.

## Flow

1. **Goal in your words.** Free text is echoed back and never used to choose a
   worker. It passes the safeguarding gate first. On a match, planning halts, the
   words are kept and the person is sent to a human.
2. **Requirements.** Each requirement is *essential* or *preferred*, and can be
   *must be verified*. Kinds are support type, communication method, language,
   access skill, credential, familiar worker, region and time. Current NDIS
   Worker Screening is a locked platform rule: it is always essential and always
   verified. Pending screening is never treated as cleared.
3. **Hard filters.** Only workers who meet every essential are shown. A worker
   is never shown if their provider is hidden, or if they fail platform checks:
   inactive, unverified profile, or a suspended provider.
4. **Ledger.** For each requirement the result answers three questions: do we
   know it, how many shown options meet it, and how many meet it on verified
   evidence. It also gives the latest evidence date. "We have the information"
   never reads as "an option meets it". Unknown never counts as met.
5. **No safe match.** If nobody qualifies, the result lists the essentials that
   blocked options and links to a person. The person's requirements are never
   lowered for them.
6. **Ordering.** The person chooses the order: fair rotation (the default, by a
   per-request seed), earliest start, most preferences met, familiar first, or
   name. Each mode sorts on one visible fact, and ties fall back to the rotation.
   The screen says how the list is ordered.
7. **Scheduling.** The request can be one-off, weekly or fortnightly (up to 26
   times). Availability windows are read in each window's own timezone. A shift
   that crosses midnight needs cover on both days. Existing shifts block time,
   plus a travel buffer. Flexibility (0–240 minutes) is the person's own setting
   and is searched in 15-minute steps, earlier first. A per-time view lets the
   person mix workers across a series.
8. **Backup rule.** The person's rule decides what happens on a cancellation:
   same worker only, known backup, verified provider pool, I choose each time,
   or undecided. Suggestions always need the person's approval.
9. **Replan on change.** `replanAfterChange` re-checks only the affected times,
   for a cancellation, unavailability, a lapsed credential or a moved time.
   Nobody is swapped silently.
10. **What will be shared.** This card lists fields, recipient, purpose and
    expiry (the end of the last shift). Health details are never in it.
    Defaults: preferred name, how to communicate, what matters today.
11. **Commitment.** The server re-runs the plan and refuses any worker who
    does not meet every essential for every chosen time. It is idempotent on a
    client key scoped to the participant: a double tap creates at most one, and
    a key reused with different terms is refused.
    - *Practice mode* (default): a simulated commitment, kept in memory.
    - *Live commitments* (`MAPABLE_CARE_MATCHING_COMMIT_ENABLED`): see below.

## Live commitments

Turned on by `MAPABLE_CARE_MATCHING_COMMIT_ENABLED`, which also needs live data.
The code is in `lib/care/matching/live-commitment.ts` and, for the worker brief, `lib/care/matching/shift-brief.ts`. Consent records are read and revoked only through `lib/consent/consent-service.ts`. There is no new table: it
reuses the existing shift-offer flow.

1. **Consent first.** A consent record goes to the worker's organisation for
   exactly the ticked fields (`dataScope`). Its purpose is
   `care.shift_brief:<key>`, it is `shareMode: once`, and it expires when the
   last shift ends. Nothing is disclosed at this point.
2. **One transaction.** It creates a care request, one *unassigned* shift per
   time, and one shift offer per shift with status `awaiting_worker`. The
   participant has already confirmed, so `participantConfirmedAt` is set. An
   offer is held for up to 72 hours, and never past the shift start.
   - The request title is generic and `shareAccessibility` stays off.
   - The brief is stored under `accessRequirementsSnapshot.shiftBrief`, which
     older worker views do not display.
3. **Idempotency.** Each offer key is `cm:<hash(participant:key)>:<occurrence>`.
   It uses the table's unique `idempotencyKey`, with `payloadHash` to detect a
   key reused with different terms. If a concurrent double tap loses the race,
   it replays what the winner created. If the write fails, the consent is
   revoked.
4. **Worker accepts** through the existing `/worker/today` page and
   `POST /api/worker/shift-offers/:id/accept`. Accepting now refuses an offer
   that would double-book the worker (`SHIFT_OFFER_WORKER_CONFLICT`).
5. **Shift brief:** `GET /api/worker/shift-offers/:id/brief`. It is shown only
   to the offered worker, while the offer is open or accepted and before the
   shift ends, and only while `checkExactPurposeConsent` still covers every
   field. Each read records a disclosure receipt.
6. **Withdraw:** `POST /api/care/matching/commitments/:careRequestId/withdraw`.
   It works before the worker accepts. It withdraws pending offers, cancels
   their unassigned shifts and revokes the brief consent. Shifts a worker has
   already accepted are left for the normal cancellation process.

A live commit (`POST /api/care/matching/commit`) answers with
`{ mode: "live", careRequestId, offerIds, consentId, replayed, status, sharingCard }`.
`consentId` was called `consentRecordId` until #780 (19 December 2026). It was
renamed before the commit flag was ever switched on, so no live client used the
old name, and keeping it would break the domain-ownership check.

## Code

| Piece | Path |
| --- | --- |
| Pure engine (no database) | `lib/care/matching/` (`engine`, `evaluate`, `requirements`, `time`, `ordering`, `schedule`, `replan`, `sharing`, `commitment`) |
| Loader (Prisma) | `lib/care/matching/repository.ts` |
| Service | `lib/care/matching/service.ts` |
| Synthetic first slice | `lib/care/matching/synthetic.ts` |
| Flags | `lib/config/care-matching.ts` |
| Live commitment and withdraw | `lib/care/matching/live-commitment.ts` |
| Worker brief (read, consent check, receipt) | `lib/care/matching/shift-brief.ts` |
| API | `POST /api/care/matching`, `POST /api/care/matching/commit`, `POST /api/care/matching/commitments/:id/withdraw`, `GET /api/worker/shift-offers/:id/brief` |
| Page | `/care/match` (`components/care/matching/CareMatchPlanner.tsx`) |
| Tests | `tests/care-matching-scheduling.test.ts`, `tests/care-matching-live-commitment.test.ts` |

## Flags (all default off)

- `MAPABLE_AI_ENABLED`, `MAPABLE_AI_CARE_ENABLED` and `MAPABLE_CARE_MATCHING_ENABLED`
  turn the page and API on.
- `MAPABLE_CARE_MATCHING_LIVE_DATA` reads real worker records. Without it the
  engine runs on synthetic workers only, and the page says so.
- `MAPABLE_CARE_MATCHING_COMMIT_ENABLED` sends real, participant-confirmed shift
  offers to workers. It needs live data too.

## Consent and privacy

- Care history (past shifts, and competency evidence specific to this person) is
  read only when the request carries the `care.summary` consent scope. Without
  it, "someone I know" is **unknown**, not "no".
- Hidden providers are always honoured, because that filter only reduces
  exposure.
- Audit events hold counts and statuses only: no goal text, names or
  requirement values.
- A self-declared `communicationCapabilities` entry is never treated as verified.

## Evidence sources (live mode)

`WorkerProfile` provides service types, regions, languages, screening and the
high-intensity flag. `AvailabilityWindow` provides weekly availability.
`WorkerCredentialEvidence` and `WorkerCompetencyEvidence` provide skills,
credentials and communication evidence, including evidence specific to this
participant. `CareShift` provides busy time and familiar workers.
`ParticipantHiddenProvider` provides hidden providers.

## Not done yet

- No live bookings, payments, funding or eligibility questions (MA-AI-034).
- The brief consent uses the existing `care.accessibility_share` scope with an
  exact purpose. A dedicated care-brief scope needs a Prisma enum migration.
- The worker page (`/worker/today`) does not yet fetch the brief; the route
  exists.
- Meeting point and phone number are not collected by this flow, so they are
  not offered for sharing.
- Venue and transport legs of the "one outing, three services" plan are not
  wired. `replanAfterChange` covers the worker side only.
- Supporter mode (`ParticipantAuthorityGrant`) is not wired. The routes act for
  the signed-in person only.
- Matching terms use a small, visible synonym list, not a model.
- The existing `/api/intelligence/care-support` readiness check is unchanged. It
  can call this engine for its worker check in a follow-up.
