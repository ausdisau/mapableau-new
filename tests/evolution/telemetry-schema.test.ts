import { describe, expect, it } from "vitest";

import {
  EvolutionTelemetryEventSchema,
  assertNoForbiddenPayloadKeys,
  EVOLUTION_FORBIDDEN_PAYLOAD_KEYS,
} from "@/lib/evolution/telemetry/schema";

describe("Evolution telemetry schema", () => {
  const base = {
    module: "search" as const,
    routeTemplate: "/api/search/interpret",
    interactionCategory: "workflow" as const,
    appVersion: "1.0.1",
    deploymentId: "dep-1",
    consentPresent: true,
    source: "synthetic" as const,
    occurredAt: new Date(),
    purpose: "experience_analytics" as const,
    tenantKey: "default",
    payload: {},
  };

  it("accepts a valid Search event", () => {
    const parsed = EvolutionTelemetryEventSchema.safeParse({
      ...base,
      workflowOutcome: "failed",
      errorCategory: "timeout",
      performanceMs: 1200,
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects non-search modules", () => {
    const parsed = EvolutionTelemetryEventSchema.safeParse({
      ...base,
      module: "billing",
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects forbidden payload keys including PII and payments", () => {
    for (const key of [
      "email",
      "keystrokes",
      "payment",
      "latitude",
      "ndis_number",
      "conversation",
    ]) {
      expect(assertNoForbiddenPayloadKeys({ [key]: "x" })).toContain(key);
    }
    expect(EVOLUTION_FORBIDDEN_PAYLOAD_KEYS.length).toBeGreaterThan(10);
  });

  it("rejects forbidden keys via zod payload record", () => {
    const parsed = EvolutionTelemetryEventSchema.safeParse({
      ...base,
      payload: { email: "a@b.c" },
    });
    expect(parsed.success).toBe(false);
  });
});
