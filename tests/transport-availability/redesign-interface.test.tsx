/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AvailabilityCheck } from "@/components/transport/availability/AvailabilityCheck";
import { ProviderAvailabilityWorkspace } from "@/components/transport/availability/ProviderAvailabilityWorkspace";

import {
  destinations,
  snapshot,
  workspace,
} from "../fixtures/transport-availability";

vi.mock("next/navigation", () => ({
  usePathname: () => "/transport/availability",
  useRouter: () => ({ refresh: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function json(body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
}

function expectLinksResolve(container: HTMLElement) {
  for (const link of within(container).getAllByRole("link")) {
    const href = link.getAttribute("href")!;
    expect(href.startsWith("#")).toBe(true);
    expect(document.getElementById(href.slice(1))).not.toBeNull();
  }
}

async function showResult() {
  // At the fixture's time, so its live readings are current.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-20T03:00:00.000Z"));
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) =>
      url.includes("/destinations") ? json(destinations) : json(snapshot),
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
  await screen.findByRole("heading", { name: "At a glance" });
}

describe("participant result, answers first", () => {
  it("puts four plain answers before the details, each with its evidence", async () => {
    await showResult();
    const glance = screen.getByRole("heading", {
      name: "At a glance",
    }).parentElement!;
    const cards = within(glance).getAllByRole("heading", { level: 4 });
    expect(cards.map((card) => card.textContent)).toEqual([
      "An accessible bay at the venue",
      "General spaces at a commuter car park nearby",
      "A wheelchair-accessible vehicle around your time",
      "An accessible drop-off point",
    ]);
    expect(within(glance).getByText("Limited availability")).toBeTruthy();
    expect(
      within(glance).getAllByText("Said, not checked").length,
    ).toBeGreaterThan(0);
    expectLinksResolve(glance);

    const ledger = screen.getByRole("heading", {
      name: "What we know about getting there",
    });
    expect(
      glance.compareDocumentPosition(ledger) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("has an index of the page, and a way back to change the trip", async () => {
    await showResult();
    const index = screen.getByRole("navigation", { name: "On this page" });
    expect(within(index).getAllByRole("link")).toHaveLength(6);
    expectLinksResolve(index);
    const change = screen.getByRole("link", {
      name: "Change the place or time",
    });
    expect(
      document.getElementById(change.getAttribute("href")!.slice(1))?.tagName,
    ).toBe("FORM");
  });
});

describe("provider operations desk", () => {
  function setup() {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-20T03:00:00.000Z"));
    render(<ProviderAvailabilityWorkspace workspace={workspace} />);
  }

  it("opens with today's overview, then operations, with standing last", () => {
    setup();
    const sections = screen
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent)
      .filter((text) => text !== "On this page");
    expect(sections).toEqual([
      "Today at a glance",
      "Vehicle availability",
      "Accessible parking at your venue",
      "Where people need transport",
      "Your NDIS standing for transport",
    ]);
    expectLinksResolve(
      screen.getByRole("navigation", { name: "On this page" }),
    );
  });

  it("counts what participants can see, and lists what needs a look", () => {
    setup();
    const overview = screen.getByRole("heading", { name: "Today at a glance" })
      .parentElement!.parentElement!;
    const tile = (label: string) =>
      within(overview).getByText(label).nextElementSibling!.textContent;
    expect(tile("Vehicles in use")).toBe("2");
    expect(tile("Free windows, next 7 days")).toBe("1");
    expect(tile("Out of service, next 7 days")).toBe("1");
    expect(tile("Venues")).toBe("1");

    const attention = screen.getByRole("heading", {
      name: "Needs attention",
    }).parentElement!;
    const items = within(attention).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toMatch(
      /No free time published for Sedan 2 \(sample\)/,
    );
    expect(items[1]!.textContent).toMatch(/free-bay update .* is out of date/);
    expectLinksResolve(attention);
  });
});
