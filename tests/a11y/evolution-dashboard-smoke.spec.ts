import { test, expect } from "@playwright/test";

/**
 * Smoke-level structure checks for the Evolution admin dashboard markup.
 * Full WCAG 2.2 AA conformance requires human evaluation; axe alone is insufficient.
 *
 * This file is skipped in default a11y CI unless EVOLUTION_A11Y_SMOKE=true
 * because /admin/evolution requires admin auth storage state.
 */
test.describe("Evolution dashboard a11y smoke", () => {
  test.skip(
    () => process.env.EVOLUTION_A11Y_SMOKE !== "true",
    "Set EVOLUTION_A11Y_SMOKE=true with admin storage state to run",
  );

  test("exposes headings and emergency controls", async ({ page }) => {
    await page.goto("/admin/evolution");
    await expect(
      page.getByRole("heading", { name: "MapAble Evolution" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Emergency controls" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Emergency pause" }),
    ).toBeVisible();
  });
});
