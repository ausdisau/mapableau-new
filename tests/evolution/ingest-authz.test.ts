import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const createMock = vi.fn();
const findUniqueMock = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    evolutionTelemetryEvent: {
      create: (...args: unknown[]) => createMock(...args),
    },
    evolutionControlState: {
      findUnique: (...args: unknown[]) => findUniqueMock(...args),
      upsert: vi.fn(),
    },
  },
}));

describe("Evolution telemetry ingest authorization", () => {
  const env = { ...process.env };

  beforeEach(() => {
    process.env = {
      ...env,
      MAPABLE_EVOLUTION_ENABLED: "true",
      MAPABLE_EVOLUTION_PAUSED: "false",
      MAPABLE_EVOLUTION_TELEMETRY_LIVE: "false",
      MAPABLE_EVOLUTION_SYNTHETIC_ALLOWED: "true",
    };
    createMock.mockReset();
    findUniqueMock.mockReset();
    findUniqueMock.mockResolvedValue({ id: "singleton", paused: false });
    createMock.mockResolvedValue({ id: "evt_1" });
    vi.resetModules();
  });

  afterEach(() => {
    process.env = { ...env };
  });

  it("rejects live telemetry when live flag is off", async () => {
    const { ingestEvolutionTelemetry } = await import(
      "@/lib/evolution/telemetry/ingest"
    );
    const result = await ingestEvolutionTelemetry({
      module: "search",
      routeTemplate: "/api/search/interpret",
      interactionCategory: "workflow",
      appVersion: "1.0.1",
      deploymentId: "d1",
      consentPresent: true,
      source: "live",
      occurredAt: new Date(),
      purpose: "experience_analytics",
      payload: {},
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("LIVE_TELEMETRY_DISABLED");
  });

  it("rejects forbidden payload keys before persistence", async () => {
    const { ingestEvolutionTelemetry } = await import(
      "@/lib/evolution/telemetry/ingest"
    );
    const result = await ingestEvolutionTelemetry({
      module: "search",
      routeTemplate: "/api/search/interpret",
      interactionCategory: "workflow",
      appVersion: "1.0.1",
      deploymentId: "d1",
      consentPresent: false,
      source: "synthetic",
      occurredAt: new Date(),
      purpose: "experience_analytics",
      payload: { email: "person@example.com" },
    });
    expect(result.ok).toBe(false);
    expect(createMock).not.toHaveBeenCalled();
  });

  it("persists synthetic events when enabled", async () => {
    const { ingestEvolutionTelemetry } = await import(
      "@/lib/evolution/telemetry/ingest"
    );
    const result = await ingestEvolutionTelemetry({
      module: "search",
      routeTemplate: "/api/search/interpret",
      interactionCategory: "workflow",
      workflowOutcome: "failed",
      appVersion: "1.0.1",
      deploymentId: "d1",
      consentPresent: false,
      source: "synthetic",
      occurredAt: new Date(),
      purpose: "experience_analytics",
      tenantKey: "tenant-a",
      organisationId: "org-a",
      payload: { latencyBucket: "p95" },
    });
    expect(result.ok).toBe(true);
    expect(createMock).toHaveBeenCalled();
    const arg = createMock.mock.calls[0]?.[0] as {
      data: { tenantKey: string; organisationId: string };
    };
    expect(arg.data.tenantKey).toBe("tenant-a");
    expect(arg.data.organisationId).toBe("org-a");
  });

  it("refuses when emergency paused", async () => {
    findUniqueMock.mockResolvedValue({ id: "singleton", paused: true });
    const { ingestEvolutionTelemetry } = await import(
      "@/lib/evolution/telemetry/ingest"
    );
    const result = await ingestEvolutionTelemetry({
      module: "search",
      routeTemplate: "/api/search/interpret",
      interactionCategory: "view",
      appVersion: "1.0.1",
      deploymentId: "d1",
      consentPresent: false,
      source: "synthetic",
      occurredAt: new Date(),
      purpose: "experience_analytics",
      payload: {},
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("EVOLUTION_PAUSED");
  });
});
