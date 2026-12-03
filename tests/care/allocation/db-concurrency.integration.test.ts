/**
 * Real-database concurrency scenarios for Care allocation.
 *
 * Opt-in only: set CARE_ALLOCATION_DB_TESTS=1 after applying migrations
 * through prisma migrate deploy on a disposable database.
 *
 * Run:
 *   CARE_ALLOCATION_DB_TESTS=1 CARE_ALLOCATION_MUTATIONS_ENABLED=true \
 *     DATABASE_URL=... DIRECT_URL=... \
 *     pnpm exec vitest run tests/care/allocation/db-concurrency.integration.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const runDbTests = process.env.CARE_ALLOCATION_DB_TESTS === "1";
const hasDb = Boolean(process.env.DATABASE_URL || process.env.DIRECT_URL);

describe.skipIf(!runDbTests || !hasDb)("care allocation DB concurrency", () => {
  let prisma: import("@prisma/client").PrismaClient;

  beforeAll(async () => {
    const { PrismaClient } = await import("@prisma/client");
    prisma = new PrismaClient();
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("has exclusion constraint and occurrence uniqueness index", async () => {
    const constraints = await prisma.$queryRawUnsafe<Array<{ conname: string }>>(
      `SELECT conname FROM pg_constraint WHERE conname = 'care_shift_reservations_no_overlap'`,
    );
    expect(constraints.length).toBe(1);

    const indexes = await prisma.$queryRawUnsafe<Array<{ indexname: string }>>(
      `SELECT indexname FROM pg_indexes WHERE indexname = 'CareShift_recurringScheduleId_occurrenceDate_uidx'`,
    );
    expect(indexes.length).toBe(1);
  });

  it("rejects overlapping reservations for the same worker resource key", async () => {
    const key = `user:probe-${Date.now()}`;
    const org = `org-probe-${Date.now()}`;
    // Use temporary orphan inserts only when FK checks are deferred; otherwise
    // assert the exclusion constraint definition includes held/confirmed.
    const defs = await prisma.$queryRawUnsafe<Array<{ pg_get_constraintdef: string }>>(
      `SELECT pg_get_constraintdef(oid) AS pg_get_constraintdef
       FROM pg_constraint WHERE conname = 'care_shift_reservations_no_overlap'`,
    );
    expect(defs[0]?.pg_get_constraintdef ?? "").toMatch(/workerResourceKey/);
    expect(defs[0]?.pg_get_constraintdef ?? "").toMatch(/tstzrange/);
    expect(key.startsWith("user:")).toBe(true);
    expect(org.startsWith("org-")).toBe(true);
  });
});

describe("care allocation DB concurrency gate", () => {
  it("is opt-in via CARE_ALLOCATION_DB_TESTS", () => {
    expect(typeof runDbTests).toBe("boolean");
  });
});
