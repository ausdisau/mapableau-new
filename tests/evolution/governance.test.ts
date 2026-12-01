import { describe, expect, it } from "vitest";

import { evaluateEvolutionGovernance } from "@/lib/evolution/guardian/governance";
import {
  evaluateEvolutionConsent,
  rejectsProhibitedObjective,
} from "@/lib/evolution/guardian/consent-bridge";

describe("Evolution guardian governance", () => {
  it("refuses conversion/engagement/revenue objectives", () => {
    expect(rejectsProhibitedObjective("maximise conversion")).toBe(true);
    expect(rejectsProhibitedObjective("reduce_search_friction")).toBe(false);

    const result = evaluateEvolutionGovernance({
      objective: "increase engagement",
      highImpact: false,
      differentialImpactEvaluated: false,
      statisticallyMeaningful: false,
      touchesProtectedLogic: false,
      uncertaintyScore: 0.2,
    });
    expect(result.decision).toBe("refuse");
  });

  it("escalates high-impact and protected-logic changes", () => {
    expect(
      evaluateEvolutionGovernance({
        highImpact: true,
        differentialImpactEvaluated: false,
        statisticallyMeaningful: false,
        touchesProtectedLogic: false,
        uncertaintyScore: 0.2,
      }).decision,
    ).toBe("escalate");

    expect(
      evaluateEvolutionGovernance({
        highImpact: false,
        differentialImpactEvaluated: false,
        statisticallyMeaningful: false,
        touchesProtectedLogic: true,
        uncertaintyScore: 0.2,
      }).decision,
    ).toBe("escalate");
  });

  it("allows synthetic telemetry without consent; requires consent for live", () => {
    expect(
      evaluateEvolutionConsent({
        consentPresent: false,
        purpose: "experience_analytics",
        source: "synthetic",
      }).allowed,
    ).toBe(true);

    expect(
      evaluateEvolutionConsent({
        consentPresent: false,
        purpose: "experience_analytics",
        source: "live",
      }).allowed,
    ).toBe(false);

    expect(
      evaluateEvolutionConsent({
        consentPresent: true,
        purpose: "experience_analytics",
        source: "live",
      }).allowed,
    ).toBe(true);
  });
});
