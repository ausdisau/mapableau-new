import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { careCheckNoSafeMatch, careCheckReview } from "../fixtures/care-check";

/**
 * Care check (/care/check) — the evidence ledger must stay usable with a
 * keyboard and a screen reader, in every state a participant can reach.
 * Runs in the signed-in "participant" project (playwright.config.ts), because
 * /care/* needs a session. The care-support API is mocked so the result
 * states render without data.
 */
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function expectNoSeriousViolations(
  page: import("@playwright/test").Page,
) {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const serious = results.violations.filter((v) =>
    ["critical", "serious"].includes(v.impact || ""),
  );
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
}

/** Audit the settled page: the ledger rows fade in over about half a second. */
async function waitForAnimations(page: import("@playwright/test").Page) {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((animation) => animation.playState !== "running"),
  );
}

async function submitWith(
  page: import("@playwright/test").Page,
  body: unknown,
) {
  await page.route("**/api/intelligence/care-support", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    }),
  );
  await page
    .getByLabel("The outcome you want, in your words")
    .fill("Get to my physio on Friday.");
  await page.getByRole("button", { name: "Check my request" }).click();
}

test.describe("Care check — /care/check", () => {
  test("form has one h1, named sections and no serious axe issues", async ({
    page,
  }) => {
    await page.goto("/care/check", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(
      page.getByRole("group", { name: "What matters to you" }),
    ).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test("an empty submit focuses the error summary", async ({ page }) => {
    await page.goto("/care/check", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Check my request" }).click();
    // Next.js renders its own route announcer with role="alert"; target ours.
    await expect(
      page.getByRole("alert").filter({ hasText: "One thing to fix" }),
    ).toBeFocused();
    await expectNoSeriousViolations(page);
  });

  test("a result focuses the verdict and the ledger passes axe", async ({
    page,
  }) => {
    await page.goto("/care/check", { waitUntil: "domcontentloaded" });
    await submitWith(page, careCheckReview);
    await expect(
      page.getByRole("heading", {
        name: "Nearly there: some things need your eye",
      }),
    ).toBeFocused();
    await expect(
      page.getByRole("list", { name: "What we checked" }),
    ).toBeVisible();
    await waitForAnimations(page);
    await expectNoSeriousViolations(page);
  });

  test("no safe match offers a person, not workers", async ({ page }) => {
    await page.goto("/care/check", { waitUntil: "domcontentloaded" });
    await submitWith(page, careCheckNoSafeMatch);
    await expect(
      page.getByRole("heading", { name: "No safe match yet" }),
    ).toBeFocused();
    await expect(
      page.getByRole("link", { name: "Find workers and times" }),
    ).toHaveCount(0);
    await waitForAnimations(page);
    await expectNoSeriousViolations(page);
  });
});
