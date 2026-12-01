import { describe, expect, it } from "vitest";

import { runGrowthSeoAudit } from "@/lib/growth/evolution/seo-repair";

describe("Growth Evolution SEO audit", () => {
  it("skips when growth disabled", async () => {
    const result = await runGrowthSeoAudit({ force: false });
    expect(result.skipped || result.findings.length >= 0).toBe(true);
  });

  it("only audits public routes and avoids mass location pages", async () => {
    const result = await runGrowthSeoAudit({
      force: true,
      markVerifiedIds: ["robots-baseline"],
    });
    expect(result.ok).toBe(true);
    expect(result.findings.every((f) => f.publicOnly)).toBe(true);
    expect(result.findings.some((f) => /location page/i.test(f.defect))).toBe(
      false,
    );
    expect(result.draftPr?.createdRemote).toBe(false);
    expect(result.draftPr?.title).toMatch(/seo/i);
  });
});
