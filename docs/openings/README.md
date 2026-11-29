# Geographic service openings and two-way provider scheduling

Feature flag: `MAPABLE_SERVICE_OPENINGS_ENABLED=true`  
Partner API also requires: `MAPABLE_DEVELOPER_PLATFORM_ENABLED=true`

OpenAPI: [`docs/api/openapi-service-openings-v1.yaml`](../api/openapi-service-openings-v1.yaml)

## What this delivers

1. Partner roster systems publish/update/withdraw versioned openings (`externalId` + `revision`) with service type, served areas, place types, capacity, access, price, travel buffers, confirmation mode and expiry.
2. Manual form on **Provider calendar** uses the same rules for smaller providers.
3. Participant discovery at `/participant/discover` matches home/work/destination, supports cross-district search (Mount Druitt ↔ St Marys), isolates transport from community support, respects travel buffers, and labels uncertain availability as requiring confirmation. List and map views stay equivalent.
4. Participants compare openings, review disclosure, and request a booking. The last place is held atomically. Status stays **Awaiting provider confirmation** until the source roster accepts with an `externalReference`.
5. Partners poll booking requests and respond with accept / decline / cancel / propose_change. Participant original choice is preserved on proposed changes. Staff can confirm for read-only integrations.
6. Resumable change feed (`/api/v1/openings/changes?cursor=`) plus provider sync health (last success, rejected updates, bookings needing attention).

## Local demo commands

### A. In-memory proof (no database)

```bash
npx tsx scripts/openings/demo-mount-druitt.ts
pnpm exec vitest run tests/openings/geo-and-engine.test.ts
```

Expected: all demo checks PASS, including Mount Druitt → St Marys confirm/cancel, last-place race, stale revision, revoked sharing, Sydney DST, keyboard path.

### B. Against a running app + database

```bash
# 1. Apply migration
pnpm exec prisma migrate deploy
# or: pnpm exec prisma db push

# 2. Generate client
pnpm exec prisma generate

# 3. Seed synthetic orgs/openings
MAPABLE_SERVICE_OPENINGS_ENABLED=true npx tsx prisma/seed-service-openings.ts

# 4. Start the app with flags
MAPABLE_SERVICE_OPENINGS_ENABLED=true \
MAPABLE_DEVELOPER_PLATFORM_ENABLED=true \
MAPABLE_PARTICIPANT_MARKETPLACE_ENABLED=true \
pnpm dev

# 5. Issue org-bound API keys (developer portal or prisma) with scopes:
#    openings_read, openings_write, booking_requests_read, booking_responses_write

# 6. Publish from two independent synthetic connectors
OPENINGS_API_BASE=http://localhost:3000/api/v1 \
OPENINGS_API_KEY=<st-marys-key> \
npx tsx scripts/openings/synthetic-provider-a.ts

OPENINGS_API_BASE=http://localhost:3000/api/v1 \
OPENINGS_API_KEY=<transport-key> \
npx tsx scripts/openings/synthetic-provider-b.ts

# 7. As a Mount Druitt participant, open /participant/discover,
#    search community_support + home + "Mount Druitt", request the St Marys opening.

# 8. Provider A polls and accepts, then cancels from its roster
POLL_BOOKINGS=true \
OPENINGS_API_KEY=<st-marys-key> \
npx tsx scripts/openings/synthetic-provider-a.ts

CANCEL_BOOKING_ID=<booking-id> \
OPENINGS_API_KEY=<st-marys-key> \
npx tsx scripts/openings/synthetic-provider-a.ts
```

## Partner scopes

| Scope | Use |
|-------|-----|
| `openings_write` | PUT/DELETE `/api/v1/openings` |
| `openings_read` | GET openings + change feed |
| `booking_requests_read` | GET `/api/v1/booking-requests` |
| `booking_responses_write` | POST `.../respond` |

## Participant statuses

| Status | Meaning |
|--------|---------|
| `awaiting_source_confirmation` | Place held; waiting for roster ack |
| `confirmed` | Roster accepted with `externalReference` |
| `interrupted` | Roster cancelled; next steps offered |
| `change_proposed` | Provider proposed different terms; original choice retained |
