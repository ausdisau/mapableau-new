import { describe, expect, it } from "vitest";

import { evaluatePatchPathPolicy } from "@/lib/evolution/policy/protected-paths";

/**
 * Placeholder regression harness referenced by Evolution repair allowlist.
 * Real Search behavioural regressions should extend this file when a finding
 * produces a draft patch.
 */
describe("Evolution Search regression harness", () => {
  it("keeps Search allowlist paths patchable", () => {
    const result = evaluatePatchPathPolicy([
      "lib/search/apply-interpretation.ts",
      "tests/evolution/search-regression.test.ts",
    ]);
    expect(result.allowed).toBe(true);
  });
});
