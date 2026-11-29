import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Response } from "@playwright/test";

import type { CommunityInfrastructureCollection } from "@/lib/access/community-infrastructure/types";

const ROUTE = "/accessibility-map/community";
const API = "/api/access/community-infrastructure";

function isCollectionResponse(response: Response, category = "all") {
  const url = new URL(response.url());
  return (
    url.pathname === API &&
    url.searchParams.get("area") === "parramatta" &&
    url.searchParams.get("category") === category
  );
}

async function readCollection(response: Response) {
  expect(response.status(), "The real community source API must succeed").toBe(
    200,
  );
  const data = (await response.json()) as CommunityInfrastructureCollection;
  expect(data.type).toBe("FeatureCollection");
  expect(data.meta.dataStatus).toBe("source_snapshot");
  expect(data.meta.truncated).toBe(false);
  expect(data.features.length).toBeGreaterThan(0);
  return data;
}

async function openCommunity(page: Page) {
  const loaded = page.waitForResponse((response) =>
    isCollectionResponse(response),
  );
  const response = await page.goto(ROUTE, { waitUntil: "domcontentloaded" });
  expect(response?.status(), "The community route must be available").toBe(200);
  const data = await readCollection(await loaded);
  await expect(
    page.getByText(
      `${data.features.length} mapped records match your filters.`,
      { exact: true },
    ),
  ).toBeVisible();
  return data;
}

async function expectNoHorizontalOverflow(page: Page) {
  const layout = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: Math.max(
      document.documentElement.scrollWidth,
      document.body.scrollWidth,
    ),
    overflowingElements: Array.from(document.querySelectorAll("main *"))
      .filter((element) => {
        const bounds = element.getBoundingClientRect();
        return bounds.width > 0 && bounds.right > window.innerWidth + 1;
      })
      .slice(0, 8)
      .map((element) => ({
        tag: element.tagName,
        className: element.className,
        text: element.textContent?.trim().slice(0, 80),
      })),
  }));
  expect(layout.content, JSON.stringify(layout, null, 2)).toBeLessThanOrEqual(
    layout.viewport + 1,
  );
}

async function expectNoSeriousAxeViolations(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const violations = result.violations.filter((item) =>
    ["serious", "critical"].includes(item.impact ?? ""),
  );
  expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
}

/**
 * Real-route checks complement the normalizer and jsdom suites. They cover
 * this page, not WCAG conformance or participant/assistive-technology review.
 * The checked-in facility API is exercised without mocking its data.
 */
test.describe("Community infrastructure", () => {
  // The site's service worker handles tile requests outside page.route().
  // Keep network-failure injection observable in this browser-test context.
  // Service-worker caching itself is outside these route/accessibility checks.
  test.use({ serviceWorkers: "block" });

  test("list, filters, council evidence and export reflow at 320px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    const initial = await openCommunity(page);
    const results = page.getByRole("list", {
      name: "Community infrastructure results",
    });
    await expect(
      page.getByRole("button", { name: "List", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".leaflet-container")).toHaveCount(0);
    await expect(results.getByRole("article")).toHaveCount(
      Math.min(initial.features.length, 40),
    );
    await expectNoHorizontalOverflow(page);

    expect(initial.features.length).toBeGreaterThan(40);
    const more = page.getByRole("button", { name: /^Show more places/ });
    await more.focus();
    await page.keyboard.press("Enter");
    await expect(results.getByRole("article")).toHaveCount(
      Math.min(initial.features.length, 80),
    );
    await expect(
      page.locator(
        `article[aria-labelledby="community-title-${initial.features[40].id}"]`,
      ),
      "Show more must lead keyboard users to the newly revealed records",
    ).toBeFocused();

    const area = page.getByRole("combobox", { name: "Study area" });
    const category = page.getByRole("combobox", { name: "Type of place" });
    const wheelchair = page.getByRole("combobox", {
      name: "Wheelchair access tag",
    });
    await area.focus();
    await page.keyboard.press("Tab");
    await expect(category).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(wheelchair).toBeFocused();
    for (const control of [area, category, wheelchair]) {
      expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }

    const filteredResponse = page.waitForResponse((response) =>
      isCollectionResponse(response, "parking"),
    );
    await category.selectOption("parking");
    const filtered = await readCollection(await filteredResponse);
    expect(
      filtered.features.every(
        (feature) => feature.properties.category === "parking",
      ),
    ).toBe(true);
    await expect(
      page.getByText(
        `${filtered.features.length} mapped records match your filters.`,
        {
          exact: true,
        },
      ),
    ).toBeVisible();
    await expect(results.getByRole("article")).toHaveCount(
      Math.min(filtered.features.length, 40),
    );

    const council = page.getByRole("region", { name: "Council information" });
    await expect(council).toContainText(
      "Counts cover the whole Parramatta study window",
    );
    for (const entry of initial.meta.councilLinkage?.councils ?? []) {
      await expect(council).toContainText(entry.name);
      await expect(council).toContainText(
        `${entry.featureCount} mapped records matched by marker location`,
      );
    }
    await council
      .getByText("Source and reuse details", { exact: true })
      .click();
    await expect(council).toContainText(
      "Bulk reuse rights for council facility information are not established",
    );
    const atlas = page.getByRole("region", { name: "Regional data atlas" });
    await atlas
      .getByText("View ABS areas and sources", { exact: true })
      .click();
    await expect(atlas).toContainText(
      "Counts cover the whole Parramatta study window before filters",
    );
    await expect(atlas).toContainText("Geography vintage: 2021");
    await expect(atlas).toContainText(
      "demographic values have not been imported here",
    );
    expect(initial.meta.atlasContext?.statisticalAreas.length).toBeGreaterThan(
      0,
    );
    for (const entry of initial.meta.atlasContext?.statisticalAreas ?? []) {
      await expect(atlas).toContainText(`Code ${entry.code}`);
      await expect(
        atlas.getByRole("link", {
          name: `${entry.name} regional statistics on ABS`,
        }),
      ).toHaveAttribute("href", entry.dataByRegionUrl);
    }
    const firstCard = results.getByRole("article").first();
    await firstCard
      .getByText("Source and evidence dates", { exact: true })
      .click();
    await expect(firstCard).toContainText(
      "Retrieval and edit dates are not access inspection dates",
    );
    await expectNoHorizontalOverflow(page);

    const exportLink = page.getByRole("link", {
      name: "Download these records as GeoJSON",
    });
    const exportPath = `${API}?area=parramatta&category=parking&wheelchair=all&format=geojson`;
    await expect(exportLink).toHaveAttribute("href", exportPath);
    const exported = await page.request.get(exportPath);
    expect(exported.status()).toBe(200);
    expect(exported.headers()["content-type"]).toContain(
      "application/geo+json",
    );
    const download =
      (await exported.json()) as CommunityInfrastructureCollection;
    expect(download.features.map((feature) => feature.id)).toEqual(
      filtered.features.map((feature) => feature.id),
    );
    await expectNoSeriousAxeViolations(page);
  });

  test("Enter and Space open matching cards when basemap tiles fail", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    // The list and marker interaction must not depend on a third-party basemap.
    let failedTiles = 0;
    await page.route(
      /^https:\/\/(?:[^/]+\.)?tile\.openstreetmap\.org\//,
      (route) => {
        if (route.request().resourceType() !== "image") return route.continue();
        failedTiles += 1;
        return route.abort("internetdisconnected");
      },
    );
    const data = await openCommunity(page);
    expect(data.features.length).toBeGreaterThan(40);
    await page.getByRole("button", { name: "Map + list", exact: true }).click();
    const map = page.getByRole("region", {
      name: "Optional map of the listed source records",
    });
    const markers = map.locator(".leaflet-marker-icon[role='button']");
    await expect(markers).toHaveCount(data.features.length);
    await expect
      .poll(() => failedTiles, {
        message:
          "At least one real basemap image request must be forced to fail",
      })
      .toBeGreaterThan(0);
    await expect(map).toContainText(
      "Map tiles are unavailable. All source records remain available in the list below.",
    );

    // The second selection crosses the first 40-card page and must reveal it.
    for (const [index, key] of [
      [0, "Enter"],
      [40, "Space"],
    ] as const) {
      const marker = markers.nth(index);
      const feature = data.features[index];
      await expect(marker).toHaveAttribute(
        "aria-label",
        new RegExp(`^${index + 1}\\. `),
      );
      await marker.focus();
      await page.keyboard.press(key);
      const card = page.locator(
        `article[aria-labelledby="community-title-${feature.id}"]`,
      );
      await expect(card).toBeFocused();
      await expect(card.getByRole("heading", { level: 3 })).toHaveText(
        feature.properties.name,
      );
    }
    const skip = page.getByRole("link", {
      name: "Skip map to the same places in a list",
    });
    await skip.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#community-results-list")).toBeFocused();
    await expectNoHorizontalOverflow(page);
    await expectNoSeriousAxeViolations(page);
  });

  test("a failed source response announces unavailability and supports keyboard retry", async ({
    page,
  }) => {
    let fail = true;
    await page.route(`**${API}?*`, async (route) => {
      if (fail) {
        await route.fulfill({
          status: 503,
          body: "Source unavailable for test",
        });
      } else {
        await route.continue();
      }
    });
    const response = await page.goto(ROUTE, { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    const sourceRegion = page.getByRole("region", {
      name: "Parramatta source records",
    });
    await expect(sourceRegion.getByRole("alert")).toContainText(
      "This does not mean there are no facilities in this area",
    );
    await expect(
      page.getByText(/No source records match these filters/),
    ).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Download these records as GeoJSON" }),
    ).toHaveCount(0);
    fail = false;
    const recovered = page.waitForResponse((response) =>
      isCollectionResponse(response),
    );
    await page.getByRole("button", { name: "Try again", exact: true }).focus();
    await page.keyboard.press("Enter");
    const data = await readCollection(await recovered);
    await expect(sourceRegion.getByRole("alert")).toHaveCount(0);
    await expect(
      page.getByText(
        `${data.features.length} mapped records match your filters.`,
        {
          exact: true,
        },
      ),
    ).toBeVisible();
  });
});
