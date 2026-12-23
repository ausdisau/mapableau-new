import { describe, expect, it } from "vitest";

import {
  assertTransitionGrowthContent,
  canTransitionGrowthContent,
  computeContentApprovalHash,
  editingInvalidatesApproval,
} from "@/lib/growth/content/state-machine";
import type { GrowthContentPayload } from "@/lib/growth/providers/types";

const basePayload: GrowthContentPayload = {
  text: "Hello MapAble",
  mediaUrls: [],
  altTexts: [],
  brandExternalId: "synthetic-mapable",
  networks: ["linkedin"],
  timezone: "Australia/Sydney",
};

describe("Growth content state machine", () => {
  it("allows the happy path and rejects unapproved publish jump", () => {
    expect(canTransitionGrowthContent("draft", "reviewed")).toBe(true);
    expect(canTransitionGrowthContent("reviewed", "approved")).toBe(true);
    expect(canTransitionGrowthContent("approved", "queued")).toBe(true);
    expect(canTransitionGrowthContent("draft", "queued")).toBe(false);
    expect(() =>
      assertTransitionGrowthContent("draft", "verified_published"),
    ).toThrow(/Invalid growth content transition/);
  });

  it("invalidates approval when content changes", () => {
    const a = computeContentApprovalHash(basePayload);
    const b = computeContentApprovalHash({
      ...basePayload,
      text: "Hello MapAble (edited)",
    });
    expect(editingInvalidatesApproval(a, b)).toBe(true);
    expect(editingInvalidatesApproval(a, a)).toBe(false);
  });
});
