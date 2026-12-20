import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { destinations, snapshot } from "../fixtures/transport-availability";

/**
 * Parking and transport check (/transport/availability). Runs in the signed-in
 * "participant" project. The accessibility workflow switches the flag on for
 * CI only; production stays off. The availability APIs are mocked so the
 * result renders without live TfNSW or NDIS data.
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

async function waitForAnimations(page: import("@playwright/test").Page) {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((animation) => animation.playState !== "running"),
  );
}

test.describe("Parking and transport check — /transport/availability", () => {
  test("form has one h1 and no serious axe issues", async ({ page }) => {
    await page.goto("/transport/availability", {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByLabel("Place or suburb")).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test("a result focuses its heading and the ledger and board pass axe", async ({
    page,
  }) => {
    await page.route("**/api/transport/availability/destinations**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(destinations),
      }),
    );
    await page.route(/\/api\/transport\/availability\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(snapshot),
      }),
    );
    await page.goto("/transport/availability", {
      waitUntil: "domcontentloaded",
    });
    await page.getByLabel("Place or suburb").fill("riverside");
    await page.getByRole("button", { name: "Search" }).click();
    await page
      .getByRole("radio", { name: /Riverside Community Theatre/ })
      .check();
    await page
      .getByRole("button", { name: "Check parking and transport" })
      .click();
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: "Riverside Community Theatre (sample)",
      }),
    ).toBeFocused();
    await expect(
      page.getByRole("list", { name: "What we know about getting there" }),
    ).toBeVisible();
    await waitForAnimations(page);
    await expectNoSeriousViolations(page);
  });

  test("the map's list matches it, and its controls work by keyboard", async ({
    page,
  }) => {
    await page.route("**/api/transport/availability/destinations**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(destinations),
      }),
    );
    await page.route(/\/api\/transport\/availability\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(snapshot),
      }),
    );
    await page.goto("/transport/availability", {
      waitUntil: "domcontentloaded",
    });
    await page.getByLabel("Place or suburb").fill("riverside");
    await page.getByRole("button", { name: "Search" }).click();
    await page
      .getByRole("radio", { name: /Riverside Community Theatre/ })
      .check();
    await page
      .getByRole("button", { name: "Check parking and transport" })
      .click();
    const list = page
      .getByRole("heading", { name: "Places on the map, as a list" })
      .locator("xpath=..")
      .getByRole("listitem");
    await expect(list).toHaveCount(snapshot.map.features.length);
    await expect(page.locator("svg[role=img] [data-feature]")).toHaveCount(
      snapshot.map.features.length,
    );

    await page.getByRole("checkbox", { name: "Distance rings" }).focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Zoom in" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(
      page.locator("[role=status]", { hasText: "Zoomed in" }),
    ).toHaveCount(1);
    await waitForAnimations(page);
    await expectNoSeriousViolations(page);
  });
});
