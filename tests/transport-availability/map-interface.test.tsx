/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { TransportMap } from "@/components/transport/availability/TransportMap";

import { snapshot } from "../fixtures/transport-availability";

afterEach(cleanup);

function setup() {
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
});
