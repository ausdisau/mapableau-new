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

import { EvidenceLedger } from "@/components/care/evidence/EvidenceLedger";
import {
  EvidenceMark,
  MetMark,
} from "@/components/care/evidence/EvidenceMarks";
import { CareCheckForm } from "@/components/intelligence/care-check/CareCheckForm";
import { CareCheckResult } from "@/components/intelligence/care-check/CareCheckResult";
import { CareSupportIntelligencePanel } from "@/components/intelligence/CareSupportIntelligencePanel";

import { careCheckNoSafeMatch, careCheckReview } from "./fixtures/care-check";

vi.mock("next/navigation", () => ({ usePathname: () => "/care/check" }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Evidence marks", () => {
  it("always pair the shape with words, and hide the shape from assistive tech", () => {
    const { container } = render(
      <>
        <EvidenceMark evidence="declared" />
        <MetMark met="unknown" />
      </>,
    );
    expect(screen.getByText("Said, not checked")).toBeTruthy();
    expect(screen.getByText("Can't tell yet")).toBeTruthy();
    for (const svg of container.querySelectorAll("svg")) {
      expect(svg.getAttribute("aria-hidden")).toBe("true");
    }
  });
});

describe("Evidence ledger", () => {
  it("is a named list where every entry answers Known, Met and Evidence", () => {
    render(
      <EvidenceLedger
        label="What we checked"
        entries={careCheckReview.checks.map((check) => ({
          id: check.id,
          label: check.label,
          explanation: check.explanation,
          known: check.ledger.known,
          met: check.ledger.met,
          evidence: check.ledger.evidence,
        }))}
      />,
    );
    const list = screen.getByRole("list", { name: "What we checked" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(careCheckReview.checks.length);
    for (const item of items) {
      const terms = within(item)
        .getAllByRole("term")
        .map((term) => term.textContent);
      expect(terms).toEqual(["Known?", "Met?", "Evidence"]);
    }
    const wheelchair = items.find((item) =>
      item.textContent?.includes("Power wheelchair clearance"),
    );
    expect(wheelchair?.textContent).toContain("Not known");
    expect(wheelchair?.textContent).toContain("Can't tell yet");
    expect(wheelchair?.textContent).toContain("No evidence");
  });
});

describe("Care check result", () => {
  it("leads with a plain verdict, highlights only the person's decisions, and offers the planner", () => {
    render(<CareCheckResult result={careCheckReview} headingLevel={2} />);

    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "Nearly there: some things need your eye",
      }),
    ).toBeTruthy();
    const decisions = screen.getByRole("heading", {
      name: "Only you can decide these",
    });
    expect(decisions.tagName).toBe("H3");
    expect(document.querySelectorAll(".care-ledger-highlight")).toHaveLength(
      careCheckReview.decisionsRequired.length,
    );
    expect(
      screen
        .getByRole("link", { name: "Find workers and times" })
        .getAttribute("href"),
    ).toBe("/care/match");
    expect(screen.getByRole("link", { name: "Talk to a person" })).toBeTruthy();
    expect(screen.getByText(/This is not a ranking/)).toBeTruthy();
    expect(screen.getAllByText("Sam Okafor")).toHaveLength(1);
  });

  it("never offers workers when there is no safe match, and keeps the essentials on show", () => {
    render(<CareCheckResult result={careCheckNoSafeMatch} headingLevel={2} />);

    expect(
      screen.getByRole("heading", { level: 2, name: "No safe match yet" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("link", { name: "Find workers and times" }),
    ).toBeNull();
    expect(screen.getByRole("link", { name: "Talk to a person" })).toBeTruthy();
    expect(
      screen.queryByRole("heading", {
        name: "People who meet every essential",
      }),
    ).toBeNull();
    for (const kept of careCheckNoSafeMatch.hardRequirements.applied) {
      expect(screen.getAllByText(kept).length).toBeGreaterThan(0);
    }
  });
});

describe("Care check form", () => {
  it("names every section and moves focus to an error summary that links to the field", async () => {
    const onSubmit = vi.fn();
    render(<CareCheckForm onSubmit={onSubmit} loading={false} />);
    const user = userEvent.setup();

    for (const name of [
      "What matters to you",
      "When and where",
      "What support",
      "How we communicate",
      "Access, backup and transport",
      "What MapAble may use",
    ]) {
      expect(screen.getByRole("group", { name })).toBeTruthy();
    }

    await user.click(screen.getByRole("button", { name: "Check my request" }));
    const summary = await screen.findByRole("alert");
    await waitFor(() => expect(document.activeElement).toBe(summary));
    const goal = screen.getByLabelText("The outcome you want, in your words");
    expect(goal.getAttribute("aria-invalid")).toBe("true");
    expect(within(summary).getByRole("link").getAttribute("href")).toBe(
      `#${goal.id}`,
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("sends what the person chose, with records off and a fair order by default", async () => {
    const onSubmit = vi.fn();
    render(<CareCheckForm onSubmit={onSubmit} loading={false} />);
    const user = userEvent.setup();

    await user.type(
      screen.getByLabelText("The outcome you want, in your words"),
      "Get to physio on Friday",
    );
    await user.click(screen.getByRole("checkbox", { name: "Personal care" }));
    await user.type(
      screen.getByLabelText("How workers should communicate with you"),
      "I use AAC{enter}Give me time",
    );
    await user.click(
      screen.getByRole("checkbox", { name: /These are essential/ }),
    );
    await user.type(
      screen.getByLabelText("Languages a worker must use"),
      "Auslan, Vietnamese",
    );
    await user.click(screen.getByRole("button", { name: "Check my request" }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({
      goal: "Get to physio on Friday",
      supportTypes: ["Personal care"],
      communicationPreferences: ["I use AAC", "Give me time"],
      communicationEssential: true,
      languages: ["Auslan", "Vietnamese"],
      includeExistingRecords: false,
      workerOrder: "rotate",
      linkedTransport: "not_sure",
    });
  });
});

describe("Care check panel", () => {
  it("moves focus to the verdict when the result arrives", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify(careCheckReview), { status: 200 }),
        ),
    );
    render(<CareSupportIntelligencePanel titleLevel={1} />);
    const user = userEvent.setup();

    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
    await user.type(
      screen.getByLabelText("The outcome you want, in your words"),
      "Get to physio",
    );
    await user.click(screen.getByRole("button", { name: "Check my request" }));

    const verdict = await screen.findByRole("heading", {
      name: "Nearly there: some things need your eye",
    });
    await waitFor(() => expect(document.activeElement).toBe(verdict));
    expect(screen.getByRole("status").textContent).toBe(
      "Your care check is ready.",
    );
  });

  it("asks a signed-out person to sign in and come back to this page", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "Unauthorised" }), {
          status: 401,
        }),
      ),
    );
    render(<CareSupportIntelligencePanel />);
    const user = userEvent.setup();

    await user.type(
      screen.getByLabelText("The outcome you want, in your words"),
      "Help on Friday",
    );
    await user.click(screen.getByRole("button", { name: "Check my request" }));

    const signIn = await screen.findByRole("link", { name: "Sign in" });
    expect(signIn.getAttribute("href")).toBe(
      "/login?callbackUrl=%2Fcare%2Fcheck",
    );
    expect(screen.getByText(/fill in the form again/)).toBeTruthy();
  });
});

describe("Sydney start time", () => {
  const originalTz = process.env.TZ;
  afterEach(() => {
    process.env.TZ = originalTz;
  });

  it("reads the start as Sydney time even on a device in Perth", async () => {
    const { sydneyWallTimeToIso } =
      await import("@/components/intelligence/care-check/sydney-time");
    process.env.TZ = "Australia/Perth";
    expect(sydneyWallTimeToIso("2026-12-25T10:00")).toBe(
      "2026-12-24T23:00:00.000Z",
    );
    expect(new Date("2026-12-25T10:00").toISOString()).not.toBe(
      "2026-12-24T23:00:00.000Z",
    );
    expect(sydneyWallTimeToIso("2026-07-01T10:00")).toBe(
      "2026-07-01T00:00:00.000Z",
    );
    expect(sydneyWallTimeToIso("not a time")).toBeNull();
  });

  it("rejects a duration that is not whole minutes", async () => {
    const onSubmit = vi.fn();
    render(<CareCheckForm onSubmit={onSubmit} loading={false} />);
    const user = userEvent.setup();
    await user.type(
      screen.getByLabelText("The outcome you want, in your words"),
      "Help on Friday",
    );
    const duration = screen.getByLabelText("How long, in minutes");
    await user.clear(duration);
    await user.type(duration, "15.5");
    await user.click(screen.getByRole("button", { name: "Check my request" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(duration.getAttribute("aria-invalid")).toBe("true");
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
