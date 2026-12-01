import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/**
 * Accessibility smoke for Connect Conferencing sandbox.
 * Does not claim WCAG conformance — see docs/connect/ACCESSIBILITY_EVALUATION.md.
 */

test.describe("Connect Conferencing sandbox a11y", () => {
  test("disabled state page has no serious axe violations", async ({
    page,
  }) => {
    // Flag defaults off in CI unless set; page should still be reachable after auth redirect or show disabled copy.
    await page.goto("/connect/sandbox");
    await page.waitForLoadState("domcontentloaded");

    // Unauthenticated users may land on login — that shell is covered elsewhere.
    const path = new URL(page.url()).pathname;
    if (path.includes("login")) {
      test.skip(
        true,
        "Auth required — run with storage state for authenticated axe",
      );
      return;
    }

    await expect(page.locator("main, [role='main'], body")).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    const serious = results.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical",
    );
    expect(
      serious,
      serious.map((v) => `${v.id}: ${v.help}`).join("\n"),
    ).toEqual([]);
  });
});
