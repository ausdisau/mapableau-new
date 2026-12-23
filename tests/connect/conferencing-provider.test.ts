import { afterEach, describe, expect, it, vi } from "vitest";

describe("Connect Conferencing provider", () => {
  afterEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
  });

  it("defaults to mock provider", async () => {
    vi.stubEnv("TELEHEALTH_VIDEO_PROVIDER", "mock");
    const { getConnectMediaProvider, getConferencingProvider } = await import(
      "@/lib/connect/provider"
    );
    expect(getConnectMediaProvider()).toBe("mock");
    const provider = getConferencingProvider();
    expect(provider.id).toBe("mock");
    const caps = provider.getCapabilities();
    expect(caps.recording).toBe(false);
    expect(caps.transcription).toBe(false);
    expect(caps.aiProcessing).toBe(false);
  });

  it("falls back to mock when livekit selected without secrets", async () => {
    vi.stubEnv("TELEHEALTH_VIDEO_PROVIDER", "livekit");
    vi.stubEnv("LIVEKIT_URL", "");
    vi.stubEnv("LIVEKIT_API_KEY", "");
    vi.stubEnv("LIVEKIT_API_SECRET", "");
    const { getConferencingProvider } = await import("@/lib/connect/provider");
    expect(getConferencingProvider().id).toBe("mock");
  });

  it("issues short-lived mock access tokens", async () => {
    const { mockConferencingAdapter } = await import(
      "@/lib/connect/provider/mock-conferencing-adapter"
    );
    const token = await mockConferencingAdapter.issueAccessToken({
      roomId: "room-1",
      userId: "user-1",
      displayName: "Alex",
      role: "participant",
      ttlSeconds: 600,
    });
    expect(token.provider).toBe("mock");
    expect(token.e2eeRequired).toBe(true);
    expect(token.token).toContain("mock:room-1:user-1");
    const expires = Date.parse(token.expiresAt);
    expect(expires).toBeGreaterThan(Date.now());
    expect(expires).toBeLessThanOrEqual(Date.now() + 600_000 + 1000);
  });
});

describe("session policies", () => {
  it("keeps recording and AI off across policy packs", async () => {
    const { getSessionPolicy } = await import(
      "@/lib/connect/policy/session-policies"
    );
    for (const kind of ["clinical", "telecare", "community"] as const) {
      const policy = getSessionPolicy(kind);
      expect(policy.recordingAllowed).toBe(false);
      expect(policy.transcriptionAllowed).toBe(false);
      expect(policy.aiProcessingAllowed).toBe(false);
    }
  });

  it("rejects disallowed roles", async () => {
    const { assertRoleAllowedInPolicy } = await import(
      "@/lib/connect/policy/session-policies"
    );
    expect(() =>
      assertRoleAllowedInPolicy("community", "practitioner"),
    ).toThrow(/not allowed/);
  });
});

describe("nerve centre assist", () => {
  it("returns non-autonomous repair proposals after extended idle", async () => {
    const { proposeAccessibilityAssist } = await import(
      "@/lib/connect/nerve-centre-assist"
    );
    const proposals = proposeAccessibilityAssist({
      turnTaking: {
        turnSeconds: 30,
        responseSeconds: 60,
        repairPrompts: ["Can you say that another way?"],
      },
      secondsSinceLastResponse: 90,
      aacPhrases: ["I need more time"],
    });
    expect(proposals.length).toBeGreaterThan(0);
    expect(proposals.every((p) => p.autonomous === false)).toBe(true);
    expect(proposals.some((p) => p.kind === "repair_prompt")).toBe(true);
  });
});
