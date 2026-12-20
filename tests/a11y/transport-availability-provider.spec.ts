import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/**
 * Publish availability (/transport/availability/provider). Runs in the signed-in
 * "provider" project against whatever the seeded provider can see: the
 * workspace when they have a transport organisation or a venue, otherwise the
 * plain "nothing to publish yet" page. Both must pass axe.
 */
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test("provider availability page has one h1 and no serious axe issues", async ({
  page,
}) => {
  await page.goto("/transport/availability/provider", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((animation) => animation.playState !== "running"),
  );
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const serious = results.violations.filter((v) =>
    ["critical", "serious"].includes(v.impact || ""),
  );
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
});
