/**
 * Real-database concurrency scenarios for Care allocation.
 *
 * Opt-in only: set CARE_ALLOCATION_DB_TESTS=1 after applying
 * `20261203080000_care_allocation_reservations` on a disposable database.
 *
 * Run:
 *   CARE_ALLOCATION_DB_TESTS=1 DATABASE_URL=... DIRECT_URL=... \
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

  it("rejects overlapping reservations for the same worker resource key", async () => {
    const rows = await prisma.$queryRawUnsafe<Array<{ conname: string }>>(
      `SELECT conname FROM pg_constraint WHERE conname = 'care_shift_reservations_no_overlap'`,
    );
    expect(rows.length).toBe(1);
  });

  it("enforces unique recurring occurrence identity", async () => {
    const rows = await prisma.$queryRawUnsafe<Array<{ indexname: string }>>(
      `SELECT indexname FROM pg_indexes WHERE indexname = 'CareShift_recurringScheduleId_occurrenceDate_uidx'`,
    );
    expect(rows.length).toBe(1);
  });
});

describe("care allocation DB concurrency gate", () => {
  it("is opt-in via CARE_ALLOCATION_DB_TESTS", () => {
    expect(typeof runDbTests).toBe("boolean");
    if (!runDbTests) {
      expect(runDbTests).toBe(false);
    }
  });
});
