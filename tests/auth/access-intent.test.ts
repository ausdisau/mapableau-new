import { describe, expect, it } from "vitest";

import {
  accessIntentCompletionPath,
  isProtectedShellPath,
  loginAccessIntentLabel,
  parseLoginAccessIntent,
  resolveAccessIntentRedirect,
  roleHasProviderConsoleAccess,
  rolesHaveProviderConsoleAccess,
} from "@/lib/auth/access-intent";

describe("parseLoginAccessIntent", () => {
  it("accepts participant and provider", () => {
    expect(parseLoginAccessIntent("participant")).toBe("participant");
    expect(parseLoginAccessIntent("provider")).toBe("provider");
  });

  it("rejects unknown values", () => {
    expect(parseLoginAccessIntent("admin")).toBeNull();
    expect(parseLoginAccessIntent("")).toBeNull();
    expect(parseLoginAccessIntent(null)).toBeNull();
  });
});

describe("loginAccessIntentLabel", () => {
  it("labels intents for the login dropdown", () => {
    expect(loginAccessIntentLabel("participant")).toBe("Participant");
    expect(loginAccessIntentLabel("provider")).toBe("Provider");
  });
});

describe("provider console capability", () => {
  it("grants provider_admin via care:read:org", () => {
    expect(roleHasProviderConsoleAccess("provider_admin")).toBe(true);
  });

  it("denies transport-only and participant roles", () => {
    expect(roleHasProviderConsoleAccess("transport_operator")).toBe(false);
    expect(roleHasProviderConsoleAccess("participant")).toBe(false);
    expect(roleHasProviderConsoleAccess("support_worker")).toBe(false);
  });

  it("grants when any assigned role qualifies", () => {
    expect(
      rolesHaveProviderConsoleAccess(["participant", "provider_admin"]),
    ).toBe(true);
    expect(
      rolesHaveProviderConsoleAccess(["participant", "family_member"]),
    ).toBe(false);
  });
});

describe("resolveAccessIntentRedirect", () => {
  it("sends participant intent to dashboard", () => {
    expect(
      resolveAccessIntentRedirect({
        intent: "participant",
        primaryRole: "participant",
      }),
    ).toEqual({ allowed: true, redirectTo: "/dashboard" });
  });

  it("blocks participant intent from entering provider or admin shells", () => {
    expect(
      resolveAccessIntentRedirect({
        intent: "participant",
        primaryRole: "provider_admin",
        requestedCallback: "/provider/calendar",
      }),
    ).toEqual({ allowed: true, redirectTo: "/dashboard" });

    expect(
      resolveAccessIntentRedirect({
        intent: "participant",
        primaryRole: "mapable_admin",
        requestedCallback: "/admin",
      }),
    ).toEqual({ allowed: true, redirectTo: "/dashboard" });
  });

  it("allows deep participant callbacks under the participant shell", () => {
    expect(
      resolveAccessIntentRedirect({
        intent: "participant",
        primaryRole: "participant",
        requestedCallback: "/dashboard/bookings",
      }),
    ).toEqual({ allowed: true, redirectTo: "/dashboard/bookings" });
  });

  it("allows provider intent for provider_admin", () => {
    expect(
      resolveAccessIntentRedirect({
        intent: "provider",
        primaryRole: "provider_admin",
      }),
    ).toEqual({ allowed: true, redirectTo: "/provider" });
  });

  it("denies provider intent for transport-only operators", () => {
    const result = resolveAccessIntentRedirect({
      intent: "provider",
      primaryRole: "transport_operator",
    });
    expect(result.allowed).toBe(false);
    expect(result.redirectTo).toBe("/dashboard");
    expect(result.error).toMatch(/not registered as a provider/i);
  });

  it("allows provider intent when provider role is secondary", () => {
    expect(
      resolveAccessIntentRedirect({
        intent: "provider",
        primaryRole: "participant",
        roles: ["participant", "provider_admin"],
        requestedCallback: "/provider/calendar",
      }),
    ).toEqual({ allowed: true, redirectTo: "/provider/calendar" });
  });

  it("denies provider intent for participants without elevating role", () => {
    const result = resolveAccessIntentRedirect({
      intent: "provider",
      primaryRole: "participant",
      requestedCallback: "/provider",
    });
    expect(result.allowed).toBe(false);
    expect(result.redirectTo).toBe("/dashboard");
    expect(result.error).toMatch(/not registered as a provider/i);
  });

  it("does not treat public /provider-finder as the provider console", () => {
    expect(
      resolveAccessIntentRedirect({
        intent: "participant",
        primaryRole: "participant",
        requestedCallback: "/provider-finder",
      }),
    ).toEqual({ allowed: true, redirectTo: "/provider-finder" });

    expect(
      resolveAccessIntentRedirect({
        intent: "provider",
        primaryRole: "provider_admin",
        requestedCallback: "/providers",
      }),
    ).toEqual({ allowed: true, redirectTo: "/provider" });
  });

  it("rejects off-site callback URLs", () => {
    expect(
      resolveAccessIntentRedirect({
        intent: "participant",
        primaryRole: "participant",
        requestedCallback: "//evil.example/phish",
      }),
    ).toEqual({ allowed: true, redirectTo: "/dashboard" });
  });
});

describe("isProtectedShellPath", () => {
  it("matches shell roots and nested paths only", () => {
    expect(isProtectedShellPath("/provider", "/provider")).toBe(true);
    expect(isProtectedShellPath("/provider/calendar", "/provider")).toBe(true);
    expect(isProtectedShellPath("/provider-finder", "/provider")).toBe(false);
    expect(isProtectedShellPath("/providers", "/provider")).toBe(false);
    expect(isProtectedShellPath("/admin", "/admin")).toBe(true);
    expect(isProtectedShellPath("/administration", "/admin")).toBe(false);
  });

  it("treats query and hash as part of the same shell root", () => {
    expect(isProtectedShellPath("/provider?tab=overview", "/provider")).toBe(
      true,
    );
    expect(isProtectedShellPath("/admin?view=bookings", "/admin")).toBe(true);
    expect(
      isProtectedShellPath("/provider-finder?q=near-me", "/provider"),
    ).toBe(false);
  });
});

describe("resolveAccessIntentRedirect with query callbacks", () => {
  it("blocks participant intent from /admin and /provider with query strings", () => {
    expect(
      resolveAccessIntentRedirect({
        intent: "participant",
        primaryRole: "participant",
        requestedCallback: "/admin?view=bookings",
      }),
    ).toEqual({ allowed: true, redirectTo: "/dashboard" });

    expect(
      resolveAccessIntentRedirect({
        intent: "participant",
        primaryRole: "participant",
        requestedCallback: "/provider?tab=overview",
      }),
    ).toEqual({ allowed: true, redirectTo: "/dashboard" });
  });

  it("keeps provider root callbacks that include query parameters", () => {
    expect(
      resolveAccessIntentRedirect({
        intent: "provider",
        primaryRole: "provider_admin",
        requestedCallback: "/provider?tab=overview",
      }),
    ).toEqual({ allowed: true, redirectTo: "/provider?tab=overview" });
  });
});

describe("accessIntentCompletionPath", () => {
  it("builds the OAuth completion URL with intent", () => {
    expect(accessIntentCompletionPath("provider")).toBe(
      "/login/access?intent=provider",
    );
    expect(
      accessIntentCompletionPath("participant", "/dashboard/messages"),
    ).toBe(
      "/login/access?intent=participant&callbackUrl=%2Fdashboard%2Fmessages",
    );
  });
});
