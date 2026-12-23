import { describe, expect, it } from "vitest";

import {
  buildIdempotencyKey,
  hourWindowIso,
  weekWindowIso,
} from "@/lib/evolution/jobs/leases";

describe("Evolution job leases helpers", () => {
  it("builds stable idempotency keys per hour window", () => {
    const d = new Date("2026-12-01T10:44:00.000Z");
    const window = hourWindowIso(d);
    expect(window).toBe("2026-12-01T10:00:00.000Z");
    expect(buildIdempotencyKey("aggregate", window)).toBe(
      "aggregate:default:2026-12-01T10:00:00.000Z",
    );
  });

  it("uses Monday-start week windows for consolidation", () => {
    // Tuesday 1 Dec 2026 UTC
    const d = new Date("2026-12-01T12:00:00.000Z");
    expect(weekWindowIso(d)).toBe("2026-11-30");
  });
});
