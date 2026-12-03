import { describe, expect, it } from "vitest";

import {
  localWallTimeToUtc,
  parseHhMm,
} from "@/lib/care/allocation/timezone";

describe("care allocation timezone conversion", () => {
  it("parses HH:MM wall times", () => {
    expect(parseHhMm("09:30")).toEqual({ hours: 9, minutes: 30 });
    expect(() => parseHhMm("25:00")).toThrow(/INVALID_LOCAL_TIME/);
  });

  it("converts Sydney standard-time morning to UTC", () => {
    // 2026-06-15 is AEST (UTC+10)
    const result = localWallTimeToUtc({
      year: 2026,
      month: 6,
      day: 15,
      hour: 9,
      minute: 0,
      timeZone: "Australia/Sydney",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.instant.toISOString()).toBe("2026-06-14T23:00:00.000Z");
    }
  });

  it("converts Sydney daylight-time morning to UTC", () => {
    // 2026-01-15 is AEDT (UTC+11)
    const result = localWallTimeToUtc({
      year: 2026,
      month: 1,
      day: 15,
      hour: 9,
      minute: 0,
      timeZone: "Australia/Sydney",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.instant.toISOString()).toBe("2026-01-14T22:00:00.000Z");
    }
  });

  it("rejects DST spring-forward gap in Sydney", () => {
    // 2026-10-04 02:30 does not exist in Australia/Sydney
    const result = localWallTimeToUtc({
      year: 2026,
      month: 10,
      day: 4,
      hour: 2,
      minute: 30,
      timeZone: "Australia/Sydney",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("SKIPPED_LOCAL_TIME");
    }
  });
});
