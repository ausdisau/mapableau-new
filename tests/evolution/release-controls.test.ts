import { describe, expect, it, beforeEach, afterEach } from "vitest";

import {
  evaluatePatchPathPolicy,
  isProtectedEvolutionPath,
  isSearchScopedPath,
} from "@/lib/evolution/policy/protected-paths";
import {
  assertCannotMergeOwnPullRequests,
  assertCannotDeployProduction,
  assertCannotRunProductionMigrations,
  assertCannotWeakenCi,
  evaluateCandidatePatchEligibility,
  EVOLUTION_HARD_PROHIBITIONS,
} from "@/lib/evolution/policy/release-controls";

describe("Evolution release controls", () => {
  const env = { ...process.env };

  beforeEach(() => {
    process.env = {
      ...env,
      MAPABLE_EVOLUTION_ENABLED: "true",
      MAPABLE_EVOLUTION_PAUSED: "false",
      MAPABLE_EVOLUTION_REPAIR_ENABLED: "true",
      MAPABLE_EVOLUTION_AUTONOMOUS_RELEASE: "false",
      MAPABLE_EVOLUTION_REPAIR_BUDGET_UNITS: "100",
    };
  });

  afterEach(() => {
    process.env = { ...env };
  });

  it("refuses protected path modifications", () => {
    expect(isProtectedEvolutionPath("lib/auth/current-user.ts")).toBe(true);
    expect(isProtectedEvolutionPath("lib/consent/consent-service.ts")).toBe(true);
    expect(isProtectedEvolutionPath("lib/stripe/client.ts")).toBe(true);
    expect(isProtectedEvolutionPath("lib/config/evolution.ts")).toBe(true);
    expect(isSearchScopedPath("lib/search/apply-interpretation.ts")).toBe(true);

    const result = evaluatePatchPathPolicy([
      "lib/auth/roles.ts",
      "lib/search/apply-interpretation.ts",
    ]);
    expect(result.allowed).toBe(false);
  });

  it("allows Search-scoped paths only", () => {
    const ok = evaluatePatchPathPolicy([
      "lib/search/apply-interpretation.ts",
      "tests/evolution/search-regression.test.ts",
    ]);
    expect(ok.allowed).toBe(true);

    const bad = evaluatePatchPathPolicy(["lib/billing/core/webhook-handler.ts"]);
    expect(bad.allowed).toBe(false);
  });

  it("never allows merge, production deploy, migrations, or CI weakening", () => {
    expect(assertCannotMergeOwnPullRequests().allowed).toBe(false);
    expect(assertCannotDeployProduction().allowed).toBe(false);
    expect(assertCannotRunProductionMigrations().allowed).toBe(false);
    expect(assertCannotWeakenCi().allowed).toBe(false);
    expect(EVOLUTION_HARD_PROHIBITIONS).toContain("merge_own_pull_requests");
  });

  it("denies candidate when evidence insufficient or budget/timeout exhausted", async () => {
    const { evaluateCandidatePatchEligibility: evalElig } = await import(
      "@/lib/evolution/policy/release-controls"
    );

    expect(
      evalElig({
        filePaths: ["lib/search/apply-interpretation.ts"],
        evidenceComplete: false,
        costUnitsUsed: 1,
        timedOut: false,
        highImpactEscalated: false,
      }).allowed,
    ).toBe(false);

    const budget = evalElig({
      filePaths: ["lib/search/apply-interpretation.ts"],
      evidenceComplete: true,
      costUnitsUsed: 9999,
      timedOut: false,
      highImpactEscalated: false,
    });
    expect(budget.allowed).toBe(false);
    if (!budget.allowed) expect(budget.reason).toBe("budget_exhausted");

    const timeout = evalElig({
      filePaths: ["lib/search/apply-interpretation.ts"],
      evidenceComplete: true,
      costUnitsUsed: 1,
      timedOut: true,
      highImpactEscalated: false,
    });
    expect(timeout.allowed).toBe(false);
    if (!timeout.allowed) expect(timeout.reason).toBe("timeout_exhausted");
  });

  it("denies high-impact escalated patches", async () => {
    void evaluateCandidatePatchEligibility;
    const { evaluateCandidatePatchEligibility: evalElig } = await import(
      "@/lib/evolution/policy/release-controls"
    );
    const result = evalElig({
      filePaths: ["lib/search/apply-interpretation.ts"],
      evidenceComplete: true,
      costUnitsUsed: 1,
      timedOut: false,
      highImpactEscalated: true,
    });
    expect(result.allowed).toBe(false);
  });
});
