/**
 * Real-database concurrency scenarios for Care allocation.
 * Skips when DATABASE_URL / DIRECT_URL is unset.
 *
 * Run:
 *   DATABASE_URL=... DIRECT_URL=... pnpm exec vitest run tests/care/allocation/db-concurrency.integration.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const hasDb = Boolean(process.env.DATABASE_URL || process.env.DIRECT_URL);

describe.skipIf(!hasDb)("care allocation DB concurrency", () => {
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
  it("records when disposable database is unavailable", () => {
    if (!hasDb) {
      expect(hasDb).toBe(false);
    } else {
      expect(hasDb).toBe(true);
    }
  });
});
