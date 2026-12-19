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
11. **Simulated commitment.** The server re-runs the plan and refuses any worker
    who does not meet every essential for every chosen time. It is idempotent on
    a client key scoped to the participant: a double tap creates at most one, and
    a key reused with different terms is refused.

## Code

| Piece | Path |
| --- | --- |
| Pure engine (no database) | `lib/care/matching/` (`engine`, `evaluate`, `requirements`, `time`, `ordering`, `schedule`, `replan`, `sharing`, `commitment`) |
| Loader (Prisma) | `lib/care/matching/repository.ts` |
| Service | `lib/care/matching/service.ts` |
| Synthetic first slice | `lib/care/matching/synthetic.ts` |
| Flags | `lib/config/care-matching.ts` |
| API | `POST /api/care/matching`, `POST /api/care/matching/commit` |
| Page | `/care/match` (`components/care/matching/CareMatchPlanner.tsx`) |
| Tests | `tests/care-matching-scheduling.test.ts` |

## Flags (all default off)

- `MAPABLE_AI_ENABLED`, `MAPABLE_AI_CARE_ENABLED` and `MAPABLE_CARE_MATCHING_ENABLED`
  turn the page and API on.
- `MAPABLE_CARE_MATCHING_LIVE_DATA` reads real worker records. Without it the
  engine runs on synthetic workers only, and the page says so.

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
- The commitment store is in memory, per process. A durable store, worker
  acceptance and writing a consent receipt (`lib/consent/exact-purpose-check.ts`)
  come before live commitments.
- Venue and transport legs of the "one outing, three services" plan are not
  wired. `replanAfterChange` covers the worker side only.
- Supporter mode (`ParticipantAuthorityGrant`) is not wired. The routes act for
  the signed-in person only.
- Matching terms use a small, visible synonym list, not a model.
- The existing `/api/intelligence/care-support` readiness check is unchanged. It
  can call this engine for its worker check in a follow-up.
