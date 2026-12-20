/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AvailabilityCheck } from "@/components/transport/availability/AvailabilityCheck";
import { TransportMap } from "@/components/transport/availability/TransportMap";

import { destinations, snapshot } from "../fixtures/transport-availability";

vi.mock("next/navigation", () => ({
  usePathname: () => "/transport/availability",
  useRouter: () => ({ refresh: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Rendered at the fixture's time, so its live readings are current. */
function setup(at = "2026-12-20T03:00:00.000Z") {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(at));
  render(
    <TransportMap
      model={snapshot.map}
      destinationName={snapshot.destination.name}
      headingId="map-heading"
    />,
  );
  return {
    list: () =>
      screen.getByRole("heading", { name: "Places on the map, as a list" })
        .parentElement!,
    map: () => screen.getByRole("img", { name: /Drawn map of/ }),
  };
}

describe("transport map", () => {
  it("lists everything the map draws, nearest first", () => {
    const { list, map } = setup();
    const items = within(list()).getAllByRole("listitem");
    expect(items).toHaveLength(snapshot.map.features.length);
    expect(map().getAttribute("aria-labelledby")).toBeTruthy();
    expect(
      screen.getByText(
        `Drawn map of ${snapshot.map.features.length} places around ${snapshot.destination.name}. The list after the map has the same places.`,
      ),
    ).toBeTruthy();
    expect(within(items[0]!).getByText(snapshot.destination.name)).toBeTruthy();
    expect(
      within(items.at(-1)!).getByText("Sample East Car Park"),
    ).toBeTruthy();
    expect(map().querySelectorAll("[data-feature]")).toHaveLength(
      snapshot.map.features.length,
    );
  });

  it("shows availability and evidence in words in the list", () => {
    const { list } = setup();
    const station = within(list())
      .getByText("Sample Station Car Park")
      .closest("li")!;
    expect(within(station).getByText("Limited availability")).toBeTruthy();
    expect(within(station).getByText("Confirmed")).toBeTruthy();
    const arcade = within(list())
      .getByText("Sample Arcade (sample)")
      .closest("li")!;
    expect(within(arcade).getByText("Unknown")).toBeTruthy();
    expect(within(arcade).getByText("Said, not checked")).toBeTruthy();
  });

  it("turns a layer off in both the map and the list", async () => {
    const { list, map } = setup();
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Live car parks (general spaces)" }),
    );
    expect(within(list()).queryByText("Sample Station Car Park")).toBeNull();
    expect(map().querySelector('[data-feature="carpark-31"]')).toBeNull();
    expect(within(list()).getAllByRole("listitem")).toHaveLength(
      snapshot.map.features.length - 3,
    );
  });

  it("shows a place from the list on the map, and says so", async () => {
    const { list, map } = setup();
    await userEvent.click(
      within(list()).getByRole("button", {
        name: "Show on map: Sample North Commuter Car Park, Live car parks (general spaces)",
      }),
    );
    expect(screen.getByRole("status").textContent).toMatch(
      /Showing Sample North Commuter Car Park on the map/,
    );
    // The view is centred on it: north is up, so its y is negative.
    expect(
      map().getAttribute("viewBox")!.split(" ").map(Number)[1],
    ).toBeLessThan(-1370);
    expect(
      map().querySelector('[data-feature="carpark-32"] circle.stroke-accent'),
    ).toBeTruthy();
  });

  it("zooms and pans with buttons, and stops at the limits", async () => {
    const { map } = setup();
    const width = () => Number(map().getAttribute("viewBox")!.split(" ")[2]);
    const start = width();
    await userEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(width()).toBe(start / 2);
    expect(screen.getByRole("status").textContent).toMatch(/Zoomed in/);
    for (let i = 0; i < 5; i++) {
      const zoomIn = screen.getByRole("button", { name: "Zoom in" });
      if (!(zoomIn as HTMLButtonElement).disabled)
        await userEvent.click(zoomIn);
    }
    expect(
      (screen.getByRole("button", { name: "Zoom in" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "East" }));
    expect(
      Number(map().getAttribute("viewBox")!.split(" ")[0]),
    ).toBeGreaterThan(-start / 16);
    await userEvent.click(screen.getByRole("button", { name: "Reset view" }));
    expect(width()).toBe(start);
  });

  it("reads out every move, even the same move twice", async () => {
    setup();
    const status = () => screen.getByRole("status").textContent;
    await userEvent.click(screen.getByRole("button", { name: "North" }));
    const first = status();
    await userEvent.click(screen.getByRole("button", { name: "North" }));
    expect(status()).not.toBe(first);
    expect(status()).toMatch(/centred .* north of where you're going/);
  });

  it("won't select a marker that a search has hidden from the list", async () => {
    const { map } = setup();
    await userEvent.type(
      screen.getByLabelText("Find a place in the list"),
      "library",
    );
    const station = map().querySelector('[data-feature="carpark-31"]')!;
    await userEvent.click(station);
    expect(screen.queryByText(/Selected Sample Station Car Park/)).toBeNull();
    expect(station.querySelector("circle.stroke-accent")).toBeNull();
  });

  it("finds a place by name, and says when nothing matches", async () => {
    const { list } = setup();
    await userEvent.type(
      screen.getByLabelText("Find a place in the list"),
      "library",
    );
    expect(within(list()).getAllByRole("listitem")).toHaveLength(2);
    await userEvent.type(
      screen.getByLabelText("Find a place in the list"),
      "zzz",
    );
    expect(screen.getByText(/Nothing matches/)).toBeTruthy();
  });

  it("says what isn't on the map", () => {
    setup();
    expect(screen.getByText("Not on this map")).toBeTruthy();
    expect(screen.getByText(/some list a home address/)).toBeTruthy();
    expect(screen.getByText(/doesn't track where vehicles are/)).toBeTruthy();
  });

  it("ages a live reading while the page stays open", () => {
    // 20 minutes after the fixture's readings: past the 15-minute limit.
    const { list } = setup("2026-12-20T03:20:00.000Z");
    const station = within(list())
      .getByText("Sample Station Car Park")
      .closest("li")!;
    expect(within(station).getByText("Stale information")).toBeTruthy();
    expect(within(station).getByText("Out of date")).toBeTruthy();
    expect(within(station).queryByText("Limited availability")).toBeNull();
    // A fact that doesn't expire on screen is left alone.
    const library = within(list())
      .getAllByText("Riverside Library (sample)")[0]!
      .closest("li")!;
    expect(within(library).getByText("Said, not checked")).toBeTruthy();
  });
});

describe("a new check", () => {
  it("opens the map afresh for the new place", async () => {
    const second = {
      ...snapshot,
      destination: {
        ...snapshot.destination,
        id: "place-2",
        name: "Riverside Library (sample)",
      },
      generatedAt: new Date(
        Date.parse(snapshot.generatedAt) + 60_000,
      ).toISOString(),
    };
    let call = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          new Response(
            JSON.stringify(
              url.includes("/destinations")
                ? destinations
                : call++ === 0
                  ? snapshot
                  : second,
            ),
            { status: 200 },
          ),
        ),
      ),
    );
    render(<AvailabilityCheck />);
    await userEvent.type(screen.getByLabelText("Place or suburb"), "riverside");
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    await userEvent.click(
      await screen.findByRole("radio", { name: /Riverside Community Theatre/ }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Check parking and transport" }),
    );
    const map = () => screen.getByRole("img", { name: /Drawn map of/ });
    await screen.findByRole("img", { name: /Drawn map of/ });
    const start = map().getAttribute("viewBox");
    await userEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    await userEvent.click(screen.getByRole("button", { name: "East" }));
    expect(map().getAttribute("viewBox")).not.toBe(start);

    await userEvent.click(
      screen.getByRole("radio", { name: /Riverside Library/ }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Check parking and transport" }),
    );
    await screen.findByRole("heading", {
      name: "Around Riverside Library (sample)",
    });
    expect(map().getAttribute("viewBox")).toBe(start);
  });
});
