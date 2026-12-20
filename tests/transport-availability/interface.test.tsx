/**
 * @vitest-environment jsdom
 */
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AvailabilityCheck } from "@/components/transport/availability/AvailabilityCheck";
import { CarParkBoard } from "@/components/transport/availability/CarParkBoard";
import { ProviderAvailabilityWorkspace } from "@/components/transport/availability/ProviderAvailabilityWorkspace";

import {
  destinations,
  snapshot,
  workspace,
} from "../fixtures/transport-availability";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => "/transport/availability",
  useRouter: () => ({ refresh }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  refresh.mockReset();
});

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

describe("participant check", () => {
  it("asks for a place before checking, without calling the server", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<AvailabilityCheck />);
    await userEvent.click(
      screen.getByRole("button", { name: "Check parking and transport" }),
    );
    expect(screen.getByText(/Search for the place you're going/)).toBeTruthy();
    expect(
      screen.getByLabelText("Place or suburb").getAttribute("aria-invalid"),
    ).toBe("true");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("searches, checks, focuses the result and shows the ledger and board", async () => {
    const fetchMock = vi.fn((url: string) =>
      url.includes("/destinations") ? json(destinations) : json(snapshot),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<AvailabilityCheck />);

    await userEvent.type(screen.getByLabelText("Place or suburb"), "riverside");
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    await userEvent.click(
      await screen.findByRole("radio", { name: /Riverside Community Theatre/ }),
    );
    await userEvent.click(
      screen.getByRole("checkbox", { name: /wheelchair-accessible vehicle/ }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Check parking and transport" }),
    );

    const heading = await screen.findByRole("heading", {
      level: 2,
      name: "Riverside Community Theatre (sample)",
    });
    await waitFor(() => expect(document.activeElement).toBe(heading));

    const checkUrl = new URL(
      String(fetchMock.mock.calls.at(-1)![0]),
      "http://localhost",
    );
    expect(checkUrl.pathname).toBe("/api/transport/availability");
    expect(checkUrl.searchParams.get("placeId")).toBe("place-1");
    expect(checkUrl.searchParams.get("wheelchairVehicle")).toBe("1");
    expect(checkUrl.searchParams.get("arriveAt")).toMatch(/Z$/);

    const ledger = screen.getByRole("list", {
      name: "What we know about getting there",
    });
    expect(within(ledger).getAllByRole("listitem")).toHaveLength(7);
    expect(screen.getByText("About 14")).toBeTruthy();
    expect(
      screen.getByText(/TfNSW does not count accessible bays/),
    ).toBeTruthy();
  });

  it("shows a failed search as a failure, not as 'no places found'", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => json({ error: "Something went wrong." }, 500)),
    );
    render(<AvailabilityCheck />);
    await userEvent.type(screen.getByLabelText("Place or suburb"), "riverside");
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /couldn't search/,
    );
    expect(screen.queryByText(/No places found/)).toBeNull();
  });

  it("offers sign-in when the session has ended", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => json({ error: "Unauthorised" }, 401)),
    );
    render(<AvailabilityCheck />);
    await userEvent.type(screen.getByLabelText("Place or suburb"), "riverside");
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    const alert = await screen.findByRole("alert");
    expect(
      within(alert).getByRole("link", { name: "Sign in" }).getAttribute("href"),
    ).toBe("/login?callbackUrl=%2Ftransport%2Favailability");
  });
});

describe("car park board", () => {
  afterEach(() => vi.useRealTimers());

  it("says Full in words, and says plainly when live data is off", () => {
    // Fixture readings are a few minutes before 3:00 am UTC on 20 December.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-20T03:00:00.000Z"));
    const { rerender } = render(
      <CarParkBoard
        headingId="cp"
        enabled
        failed={false}
        readings={snapshot.carParks.readings}
      />,
    );
    expect(screen.getByText("no general spaces")).toBeTruthy();
    rerender(
      <CarParkBoard
        headingId="cp"
        enabled={false}
        failed={false}
        readings={[]}
      />,
    );
    expect(screen.getByText(/isn't switched on here yet/)).toBeTruthy();
  });

  it("marks readings out of date once they age past 15 minutes on screen", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-20T03:20:00.000Z"));
    render(
      <CarParkBoard
        headingId="cp"
        enabled
        failed={false}
        readings={snapshot.carParks.readings}
      />,
    );
    expect(screen.queryByText("no general spaces")).toBeNull();
    expect(screen.getAllByText("Out of date").length).toBe(3);
  });

  it("won't say there's no car park nearby when some couldn't be read", () => {
    render(
      <CarParkBoard
        headingId="cp"
        enabled
        failed={false}
        incomplete
        readings={[]}
      />,
    );
    expect(screen.getByText(/didn't answer for some car parks/)).toBeTruthy();
  });
});

describe("provider workspace", () => {
  it("shows demand only in groups, and counts the hidden ones", () => {
    render(<ProviderAvailabilityWorkspace workspace={workspace} />);
    const table = screen.getByRole("table", {
      name: /Trip requests by destination suburb/,
    });
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    expect(screen.getByText("11 smaller groups are hidden.")).toBeTruthy();
  });

  it("publishes a vehicle window with the organisation and ISO times", async () => {
    const fetchMock = vi.fn(() => json({ window: {} }, 201));
    vi.stubGlobal("fetch", fetchMock);
    render(<ProviderAvailabilityWorkspace workspace={workspace} />);
    await userEvent.click(
      screen.getByRole("radio", { name: "Out of service" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Publish window" }),
    );
    await screen.findByText(/Published. Participants can see it now./);
    const [url, init] = fetchMock.mock.calls[0]! as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("/api/transport/availability/vehicles");
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({
      organisationId: "org-1",
      vehicleId: "v1",
      available: false,
    });
    expect(body.startAt).toMatch(/Z$/);
    expect(refresh).toHaveBeenCalled();
  });

  it("starts fresh when switching organisation, so no other fleet's vehicle is kept", async () => {
    const fetchMock = vi.fn(() => json({ window: {} }, 201));
    vi.stubGlobal("fetch", fetchMock);
    const { rerender } = render(
      <ProviderAvailabilityWorkspace workspace={workspace} />,
    );
    const other = {
      ...workspace,
      operator: {
        ...workspace.operator!,
        organisationId: "org-2",
        vehicles: [
          {
            ...workspace.operator!.vehicles[0]!,
            id: "v9",
            displayName: "Bus 9 (sample)",
          },
        ],
      },
    };
    rerender(<ProviderAvailabilityWorkspace workspace={other} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Publish window" }),
    );
    await screen.findByText(/Published/);
    const [, init] = fetchMock.mock.calls[0]! as unknown as [
      string,
      RequestInit,
    ];
    expect(JSON.parse(String(init.body))).toMatchObject({
      organisationId: "org-2",
      vehicleId: "v9",
    });
  });

  it("hides publishing from staff who can only read", () => {
    render(
      <ProviderAvailabilityWorkspace
        workspace={{
          ...workspace,
          operator: { ...workspace.operator!, canManage: false },
        }}
      />,
    );
    expect(screen.queryByRole("button", { name: "Publish window" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Withdraw/ })).toBeNull();
  });

  it("recovers the publish button when the connection drops", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
    );
    render(<ProviderAvailabilityWorkspace workspace={workspace} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Publish window" }),
    );
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /couldn't reach MapAble/,
    );
    expect(
      (
        screen.getByRole("button", {
          name: "Publish window",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });

  it("rejects a free-bay count that isn't a whole number", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<ProviderAvailabilityWorkspace workspace={workspace} />);
    await userEvent.type(
      screen.getByLabelText("Free right now (optional)"),
      "two",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Publish parking" }),
    );
    expect(screen.getByRole("alert").textContent).toMatch(
      /bays free right now/,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a bay count that isn't a whole number before sending", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<ProviderAvailabilityWorkspace workspace={workspace} />);
    const bays = screen.getByLabelText("Accessible bays at the venue");
    await userEvent.clear(bays);
    await userEvent.type(bays, "two");
    await userEvent.click(
      screen.getByRole("button", { name: "Publish parking" }),
    );
    expect(screen.getByRole("alert").textContent).toMatch(/whole number/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
