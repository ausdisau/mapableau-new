# Care allocation and shift lifecycle

**Status:** implementation in progress on feature branch; live assignment and external writes remain disabled.  
**Domain owner:** `lib/care/` (+ `app/api/care/`).  
**Authoritative command entry:** `executeCareAllocationCommand` in `lib/care/allocation/`.

## Architecture

MapAble Care owns native rostering. Deputy / RotaWiz / Xero adapters are optional and fail closed.

```
API / recovery callers
  → care allocation commands (Zod + action permissions)
  → Prisma interactive transaction
      · staffing slot + CareShiftReservation
      · PostgreSQL exclusion on workerResourceKey
      · AuditEvent + CareSchedulingCommandReceipt + CloudEventOutbox
  → post-commit notifications / adapter attempts (disabled in pilot)
```

Compatibility projections: `CareShift.workerProfileId` and status mirror the primary confirmed reservation. `CareBookingWorker` remains booking/team affiliation only — not a time reservation.

## Commands and permissions

| Command | Who |
| --- | --- |
| `propose_allocation` / `confirm_allocation` / `amend_shift` / `cancel_*` / `approve_swap` | Provider scheduler in org scope (or admin) |
| `accept_offer` / `decline_offer` | Offer’s worker only |
| `record_attendance` | Assigned worker or provider org |
| `record_worker_notes` | Assigned worker only (cannot reassign) |
| Participant offer confirm | Participant or current `care_decision` delegate |

Caller-supplied roles, tenant IDs, or participant IDs are not trusted. Automated callers must use the same command service with narrow permissions.

## Confirmation semantics

Confirmation is a short DB-only transaction that:

1. Validates actor/action/tenant authority  
2. Locks the exact occurrence + staffing slot and expected revision  
3. Resolves stable worker identity (`user:<id>` or `worker_profile:<id>`)  
4. Rechecks unavailability, overlapping reservations, and hold expiry  
5. Confirms/holds the reservation and invalidates competing offers  
6. Writes audit, command receipt, and outbox event atomically  

External calls happen after commit. Transient serialization failures retry with fresh reads; genuine overlaps / stale offers / expired credentials do not.

## Idempotency

Receipts are scoped by `(organisationId, action, actorUserId, idempotencyKey)` and store an input hash.

- Same key + same input → replay recorded result  
- Same key + different input → `IDEMPOTENCY_CONFLICT`  
- Historical replay of a now-cancelled shift is marked `historical`

## Reservations

Occupying states: `held`, `confirmed`. Released via explicit transitions (`cancelled`, `expired`, `replaced`). Hold expiry is reclaimed during allocation and by cleanup — not by a time-dependent unique index predicate alone.

Group multi-participant delivery is **unsupported** (`GROUP_DELIVERY_UNSUPPORTED`). Two workers / one participant uses two staffing slots.

## Recurrence and timezone

Occurrences are generated from local wall-clock + stored IANA timezone (`Australia/Sydney` default). DST gaps and folds are rejected (`SKIPPED_LOCAL_TIME` / `AMBIGUOUS_LOCAL_TIME`). Overnight shifts roll the end to the next local day. Occurrence identity is unique on `(recurringScheduleId, occurrenceDate)`. Recurring rows do not set `CareShift.bookingId`.

## Notifications and integrations

`CloudEventOutbox` is authoritative. Claim uses expiring leases + ownership tokens. Memory integration outbox is scaffolding only.

Adapters return explicit states: `disabled`, `not_configured`, `not_implemented`, `dry_run`, `pending`, `acknowledged`, `unknown`, `requires_review`. `ok: true` requires remote acknowledgement identifiers. Live external writes stay disabled.

A failed notification opens an exception; it does not undo a valid allocation.

## Exceptions

`CareSchedulingException` holds occurrence, reason, urgency, responsible org/owner, deadline, next action, and resolution history. Covers unfilled shifts, missed responses, stale eligibility, late check-ins, failed notifications, and partner-sync uncertainty.

## Migration / remediation

Migration: `prisma/migrations/20261203080000_care_allocation_reservations`.  
Remediation (read-only): `pnpm exec tsx scripts/care/remediate-allocation-overlaps.ts`.  
Do not fabricate consent/acceptance during backfill; mark `requires_review`.

## Rollback

1. Keep feature flags off (`MAPABLE_AUTOMATIC_ASSIGNMENT_ENABLED`, Deputy/Xero live, scheduler mutation publishers).  
2. Stop routing new writers to commands only if a severe defect appears — prefer forward fix.  
3. Do not drop reservation tables while active commitments exist.  
4. Exclusion constraint can be deferred on shared DBs until remediation findings are cleared.

## Supervised-pilot checklist (proposed targets)

- Zero confirmed shifts without required authority, approvals, and reservation  
- Zero unresolved invalid overlaps within verified scheduling coverage  
- Every material change has actor, reason, version, and outcome  
- Communication dispatch and acknowledgement measured separately  
- Every urgent exception has an owner and response deadline  
- Participant decisions recorded wherever required  
- Delivered / late / cancelled / missed services reported with clear denominators  

Label these as **proposed** until evidenced in a supervised pilot.
