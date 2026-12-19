import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    participantProviderRelationship: {
      findUnique: vi.fn().mockResolvedValue({ providerOrgId: "org-1", status: "active" }),
    },
  },
}));

import { verifyPaceEndorsement } from "@/lib/ndis/pace-service";

describe("PACE endorsement check", () => {
  it("leaves the budget unknown when none is recorded", async () => {
    const result = await verifyPaceEndorsement("participant-1", "org-1", "0001");

    expect(result.authorized).toBe(true);
    expect(result.profile).toMatchObject({
      remainingCategoryBudget: null,
      totalCategoryBudget: null,
      expirationDate: null,
      budgetEvidence: "unknown",
    });
    expect(result.warnings.join(" ")).toMatch(/no plan budget is recorded/i);
    expect(result.warnings.join(" ")).not.toMatch(/below 10%/);
  });
});
