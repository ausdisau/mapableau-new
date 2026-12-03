# Care allocation and shift lifecycle

**Status:** corrective pass on feature branch; **not** certified for live participant support.  
**Domain owner:** `lib/care/` (+ `app/api/care/`).  
**Authoritative command entry:** `executeCareAllocationCommand` in `lib/care/allocation/`.

## Server gates (enforced)

| Env flag | Default | Effect |
| --- | --- | --- |
| `CARE_ALLOCATION_MUTATIONS_ENABLED` | unset/`false` | When not `true`, all allocation mutation commands are rejected (`FORBIDDEN` / `ALLOCATION_MUTATIONS_DISABLED`). |
| `CARE_ALLOCATION_MULTI_WORKER_ENABLED` | unset/`false` | When not `true`, occurrences with `requiredStaffingSlots > 1` cannot be allocated (`PILOT_SINGLE_WORKER_ONLY`). |

Documentation alone is not the control surface — the command service checks these flags.

## Architecture

MapAble Care owns native rostering. Deputy / RotaWiz / Xero adapters are optional and fail closed.

```
API / recovery callers
  → care allocation commands (Zod + action permissions + mutation gate)
  → Prisma interactive transaction
      · SELECT … FOR UPDATE on CareShift
      · receipt lookup before revision check
      · eligibility (screening, credentials, unavailability, availability windows)
      · staffing slot + CareShiftReservation
      · PostgreSQL exclusion on workerResourceKey
      · optimistic revision write (updateMany where revision matches)
      · AuditEvent + CareSchedulingCommandReceipt + CloudEventOutbox
  → post-commit notifications / adapter attempts (disabled unless separately enabled)
```

Compatibility projections: `CareShift.workerProfileId` mirrors the primary confirmed reservation. `CareBookingWorker` remains booking/team affiliation only — not a time reservation.

## Commands and permissions

| Command | Who | Notes |
| --- | --- | --- |
| `propose_allocation` | Provider org / admin | Hold only |
| `confirm_allocation` | Provider org / admin | Allocates reservation; **`workerAcceptanceStatus` stays `pending`** unless a linked offer is already accepted |
| `accept_offer` / `decline_offer` | Offer’s worker only | Acceptance is the worker decision path |
| `amend_shift` | Provider org / admin | Resets worker + participant acceptance to pending; opens exception |
| `cancel_assignment` | Provider org / admin | Releases reservation/slot; **does not cancel the occurrence** |
| `cancel_occurrence` | Provider org / admin | Cancels the whole support occurrence |
| `record_attendance` | Assigned worker (any confirmed reservation) or provider | Cancelled occurrence → review exception, no state revive |
| `record_worker_notes` | Assigned worker only | Cannot reassign |

Participant offer confirm remains separate (`executeParticipantOfferConfirm`).

## Confirmation semantics

1. Mutation gate + parse + permissions  
2. Row-lock occurrence (`FOR UPDATE`)  
3. Replay matching receipt **before** treating revision as stale  
4. Resolve stable worker identity (`user:<id>` or `worker_profile:<id>`)  
5. Revalidate eligibility (active, org, screening, high-intensity, credentials, unavailability, availability windows when present)  
6. Confirm/hold reservation; invalidate competing offers  
7. Optimistic revision bump; audit + receipt + outbox in the same transaction  

Provider allocation and worker acceptance are distinct statuses. A provider may allocate under policy with truthful `pending` acceptance.

## Cancellation / amendment / attendance

- **Assignment cancel** → release one reservation, reopen slot, open `ASSIGNMENT_CANCELLED` recovery exception; occurrence stays open with staffing deficit.  
- **Occurrence cancel** → cancel shift + occupying reservations + slots; open `OCCURRENCE_CANCELLED`.  
- **Material amend** → forbidden for cancelled/completed/approved; resets acceptances; `MATERIAL_TERMS_CHANGED`.  
- **Offline attendance after cancel** → `OFFLINE_ATTENDANCE_AFTER_CANCEL` exception; shift state unchanged.

## API contract

Assignment and offer-accept endpoints require caller-stable `idempotencyKey`. Booking assignment accepts exact `careShiftId` + optional `expectedShiftRevision`. Admin shift create no longer writes `worker_assigned` without a reservation; optional `workerProfileId` routes through `confirm_allocation` after create.

## Idempotency

Receipts are scoped by `(organisationId, action, actorUserId, idempotencyKey)` and store an input hash.

- Same key + same input → replay recorded result (even if revision advanced)  
- Same key + different input → `IDEMPOTENCY_CONFLICT`

## Reservations and migrations

- `20261203080000_care_allocation_reservations` — tables, exclusion, occurrence uniqueness, outbox leases  
- `20261203093000_care_allocation_enums_and_backfill` — Prisma enum alignment + legacy assignment backfill (conflicts skipped for remediation)

Occupying states: `held`, `confirmed`. Remediation (read-only): `pnpm exec tsx scripts/care/remediate-allocation-overlaps.ts`.

Group multi-participant delivery remains **unsupported**. Multi-worker single participant requires `CARE_ALLOCATION_MULTI_WORKER_ENABLED=true`.

## Recurrence and series amend

Occurrences use stored IANA timezone. DST gaps/folds are rejected. Series amend scopes preserve each occurrence’s local calendar date and apply wall-clock time-of-day changes; completed/approved history is skipped; schedule `startTimeLocal`/`endTimeLocal` update for `this_and_following` / `whole_series`.

## Notifications and integrations

`CloudEventOutbox` uses expiring leases + ownership tokens. Adapters must not report `ok: true` without remote IDs. Dry-run returns `ok: false` with `state: dry_run`.

## Supervised-pilot checklist (proposed)

Still **proposed** until evidenced against a disposable migrated DB and authenticated preview journeys:

- Competing assign / accept / cancel races  
- Retry receipt replay  
- Credential change after offer  
- Assignment cancel leaves occurrence open  
- Offline attendance after cancel → review  
- DST boundary series  
- Outbox lease recovery  
- Explicit `CARE_ALLOCATION_MUTATIONS_ENABLED=true` on the preview environment only  

## Rollback

1. Leave `CARE_ALLOCATION_MUTATIONS_ENABLED` unset/false.  
2. Prefer forward fix over dropping reservation tables while commitments exist.  
3. Clear remediation overlaps before relying on exclusion against shared data.
