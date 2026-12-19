import { beforeEach, describe, expect, it, vi } from "vitest";

const purposeConsent = vi.hoisted(() => ({
  findActivePurposeConsent: vi.fn(),
  grantPurposeConsent: vi.fn(),
  withdrawPurposeConsent: vi.fn(),
}));

vi.mock("@/lib/consent/purpose-consent-service", () => purposeConsent);
vi.mock("@/lib/audit/audit-event-service", () => ({
  createAuditEvent: vi.fn().mockResolvedValue(undefined),
}));

import { resolveMatchingConsent, SI_MATCHING_CONSENT } from "@/lib/support-intelligence/consent";

describe("Support Intelligence matching consent", () => {
  beforeEach(() => {
    purposeConsent.findActivePurposeConsent.mockReset();
    purposeConsent.grantPurposeConsent.mockReset();
    purposeConsent.withdrawPurposeConsent.mockReset();
  });

  it("uses stored consent without needing a tick in the request", async () => {
    purposeConsent.findActivePurposeConsent.mockResolvedValue({ id: "consent-1" });
    const decision = await resolveMatchingConsent({ userId: "p1", consentTicked: false, withdraw: false });

    expect(decision).toEqual({ ok: true, source: "stored", consentId: "consent-1" });
    expect(purposeConsent.grantPurposeConsent).not.toHaveBeenCalled();
    expect(purposeConsent.findActivePurposeConsent).toHaveBeenCalledWith({
      subjectUserId: "p1",
      ...SI_MATCHING_CONSENT,
    });
  });

  it("records a tick as stored consent the first time", async () => {
    purposeConsent.findActivePurposeConsent.mockResolvedValue(null);
    purposeConsent.grantPurposeConsent.mockResolvedValue({ id: "consent-2" });
    const decision = await resolveMatchingConsent({ userId: "p1", consentTicked: true, withdraw: false });

    expect(decision).toEqual({ ok: true, source: "granted_now", consentId: "consent-2" });
    expect(purposeConsent.grantPurposeConsent).toHaveBeenCalledWith(
      expect.objectContaining({
        subjectUserId: "p1",
        scope: "support_profile.read",
        purpose: "support_intelligence.matching",
      }),
    );
  });

  it("refuses without stored consent or a tick, and processes nothing", async () => {
    purposeConsent.findActivePurposeConsent.mockResolvedValue(null);
    const decision = await resolveMatchingConsent({ userId: "p1", consentTicked: false, withdraw: false });

    expect(decision.ok).toBe(false);
    if (!decision.ok) expect(decision.reasonCode).toBe("consent_missing");
    expect(purposeConsent.grantPurposeConsent).not.toHaveBeenCalled();
  });

  it("revokes stored consent on withdrawal, even if a tick is also sent", async () => {
    purposeConsent.withdrawPurposeConsent.mockResolvedValue(1);
    const decision = await resolveMatchingConsent({ userId: "p1", consentTicked: true, withdraw: true });

    expect(decision.ok).toBe(false);
    if (!decision.ok) expect(decision.reasonCode).toBe("consent_withdrawn");
    expect(purposeConsent.withdrawPurposeConsent).toHaveBeenCalledTimes(1);
    expect(purposeConsent.grantPurposeConsent).not.toHaveBeenCalled();
  });
});

describe("Purpose consent service", () => {
  it("only finds active, unexpired self-processing consent for the exact purpose", async () => {
    vi.resetModules();
    const findFirst = vi.fn().mockResolvedValue({ id: "c1" });
    vi.doMock("@/lib/prisma", () => ({ prisma: { consentRecord: { findFirst, findMany: vi.fn() } } }));
    vi.doMock("@/lib/consent/consent-service", () => ({ grantConsent: vi.fn(), revokeConsent: vi.fn() }));
    const service = await vi.importActual<typeof import("@/lib/consent/purpose-consent-service")>(
      "@/lib/consent/purpose-consent-service",
    );

    await expect(
      service.findActivePurposeConsent({
        subjectUserId: "p1",
        scope: "support_profile.read",
        purpose: "support_intelligence.matching",
      }),
    ).resolves.toEqual({ id: "c1" });
    const where = findFirst.mock.calls[0]?.[0]?.where;
    expect(where).toMatchObject({
      subjectUserId: "p1",
      scope: "support_profile_read",
      purpose: "support_intelligence.matching",
      status: "active",
      grantedToUserId: null,
      grantedToOrganisationId: null,
    });
    vi.doUnmock("@/lib/prisma");
    vi.doUnmock("@/lib/consent/consent-service");
  });

  it("revokes every active record for the purpose on withdrawal", async () => {
    vi.resetModules();
    const revokeConsent = vi.fn().mockResolvedValue(undefined);
    vi.doMock("@/lib/prisma", () => ({
      prisma: {
        consentRecord: {
          findFirst: vi.fn(),
          findMany: vi.fn().mockResolvedValue([{ id: "c1" }, { id: "c2" }]),
        },
      },
    }));
    vi.doMock("@/lib/consent/consent-service", () => ({ grantConsent: vi.fn(), revokeConsent }));
    const service = await vi.importActual<typeof import("@/lib/consent/purpose-consent-service")>(
      "@/lib/consent/purpose-consent-service",
    );

    const count = await service.withdrawPurposeConsent({
      subjectUserId: "p1",
      scope: "support_profile.read",
      purpose: "support_intelligence.matching",
    });
    expect(count).toBe(2);
    expect(revokeConsent).toHaveBeenNthCalledWith(1, "c1", "p1");
    expect(revokeConsent).toHaveBeenNthCalledWith(2, "c2", "p1");
    vi.doUnmock("@/lib/prisma");
    vi.doUnmock("@/lib/consent/consent-service");
  });
});
