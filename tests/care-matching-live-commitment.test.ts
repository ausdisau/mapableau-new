import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/audit/audit-event-service", () => ({ createAuditEvent: vi.fn() }));
vi.mock("@/lib/consent/consent-service", () => ({
  grantConsent: vi.fn(async () => ({ id: "consent-1" })),
  revokeConsent: vi.fn(async () => ({})),
  findLatestConsentIdForPurpose: vi.fn(async () => null),
  revokeActiveConsentsForPurpose: vi.fn(async () => 0),
}));
vi.mock("@/lib/consent/exact-purpose-check", () => ({ checkExactPurposeConsent: vi.fn() }));
vi.mock("@/lib/trust/fabric/receipt-service", () => ({ recordDisclosureReceipt: vi.fn() }));
vi.mock("@/lib/prisma", () => {
  const shiftOffer = { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), updateMany: vi.fn() };
  const careShift = { create: vi.fn(), updateMany: vi.fn(), findFirst: vi.fn(), update: vi.fn() };
  const careRequest = { create: vi.fn(), updateMany: vi.fn() };
  return {
    prisma: {
      shiftOffer,
      careShift,
      careRequest,
      $transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback({ shiftOffer, careShift, careRequest }),
      ),
    },
  };
});

import { IdempotencyKeyReusedError } from "@/lib/care/matching/commitment";
import {
  briefPurpose,
  commitCareMatchLive,
  commitmentKeyBase,
  requestTypeFor,
  withdrawCareMatchCommitment,
  type LiveCommitInput,
} from "@/lib/care/matching/live-commitment";
import { readShiftBriefForWorker } from "@/lib/care/matching/shift-brief";
import { workerAcceptShiftOffer } from "@/lib/care/shift-offer-service";
import {
  findLatestConsentIdForPurpose,
  grantConsent,
  revokeActiveConsentsForPurpose,
  revokeConsent,
} from "@/lib/consent/consent-service";
import { checkExactPurposeConsent } from "@/lib/consent/exact-purpose-check";
import { prisma } from "@/lib/prisma";
import { recordDisclosureReceipt } from "@/lib/trust/fabric/receipt-service";

const NOW = new Date("2026-12-20T00:00:00.000Z");
const input: LiveCommitInput = {
  participantId: "participant-1",
  idempotencyKey: "tap-0001-abcd",
  worker: { workerProfileId: "worker-1", organisationId: "org-1", displayName: "Aroha" },
  times: [
    { occurrenceId: "occ-2", startAt: "2027-01-15T07:00:00.000Z", endAt: "2027-01-15T11:00:00.000Z" },
    { occurrenceId: "occ-1", startAt: "2027-01-08T07:00:00.000Z", endAt: "2027-01-08T11:00:00.000Z" },
  ],
  supportTypes: ["Community access"],
  backupRule: "known_backup",
  sharedFields: ["preferred_name", "communication_summary"],
  briefValues: { preferred_name: "Alex", communication_summary: "Communicates using AAC", phone_number: "should not be stored" },
  now: NOW,
};

let offerCounter = 0;
beforeEach(() => {
  vi.clearAllMocks();
  offerCounter = 0;
  vi.mocked(prisma.shiftOffer.findMany).mockResolvedValue([]);
  vi.mocked(prisma.careRequest.create).mockResolvedValue({ id: "request-1" } as never);
  vi.mocked(prisma.careShift.create).mockImplementation((async () => ({ id: `shift-${offerCounter + 1}` })) as never);
  vi.mocked(prisma.shiftOffer.create).mockImplementation((async () => {
    offerCounter += 1;
    return { id: `offer-${offerCounter}` };
  }) as never);
});

describe("live commitment", () => {
  it("records consent for exactly the ticked fields, then creates participant-confirmed offers", async () => {
    const result = await commitCareMatchLive(input);

    expect(result).toMatchObject({ careRequestId: "request-1", offerIds: ["offer-1", "offer-2"], replayed: false, status: "awaiting_worker" });
    expect(grantConsent).toHaveBeenCalledWith(
      expect.objectContaining({
        subjectUserId: "participant-1",
        grantedToOrganisationId: "org-1",
        dataScope: ["preferred_name", "communication_summary"],
        expiryDate: new Date("2027-01-15T11:00:00.000Z"),
        recordDisclosureOnGrant: false,
        purpose: briefPurpose(commitmentKeyBase("participant-1", "tap-0001-abcd")),
      }),
    );

    const requestData = vi.mocked(prisma.careRequest.create).mock.calls[0][0].data;
    expect(requestData).toMatchObject({ title: "Support request", description: "", shareAccessibility: false, requestType: "community_access" });

    const shiftCalls = vi.mocked(prisma.careShift.create).mock.calls.map((call) => call[0].data);
    expect(shiftCalls.map((data) => (data.startAt as Date).toISOString())).toEqual([
      "2027-01-08T07:00:00.000Z",
      "2027-01-15T07:00:00.000Z",
    ]);
    // Unassigned until the worker accepts; brief kept off the key older views show.
    expect(shiftCalls[0]).not.toHaveProperty("workerProfileId");
    const snapshot = shiftCalls[0].accessRequirementsSnapshot as { summary?: unknown; shiftBrief: { fields: Record<string, string> } };
    expect(snapshot.summary).toBeUndefined();
    expect(snapshot.shiftBrief.fields).toEqual({ preferred_name: "Alex", communication_summary: "Communicates using AAC" });

    const offerData = vi.mocked(prisma.shiftOffer.create).mock.calls[0][0].data;
    expect(offerData).toMatchObject({ status: "awaiting_worker", participantConfirmedAt: NOW, workerProfileId: "worker-1" });
    // Held for at most 72 hours, never past the shift start.
    expect(offerData.expiresAt).toEqual(new Date("2026-12-23T00:00:00.000Z"));
  });

  it("replays a double tap without creating anything new", async () => {
    const first = await commitCareMatchLive(input);
    const hash = vi.mocked(prisma.shiftOffer.create).mock.calls[0][0].data.payloadHash;
    vi.clearAllMocks();
    vi.mocked(prisma.shiftOffer.findMany).mockResolvedValue([
      { id: "offer-1", status: "awaiting_worker", payloadHash: hash, careShift: { careRequestId: "request-1" } },
      { id: "offer-2", status: "awaiting_worker", payloadHash: hash, careShift: { careRequestId: "request-1" } },
    ] as never);
    vi.mocked(findLatestConsentIdForPurpose).mockResolvedValue("consent-1");

    const second = await commitCareMatchLive(input);
    expect(second).toMatchObject({ replayed: true, careRequestId: first.careRequestId, offerIds: first.offerIds });
    expect(grantConsent).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("refuses a reused key with different terms, and a key whose request was withdrawn", async () => {
    vi.mocked(prisma.shiftOffer.findMany).mockResolvedValue([
      { id: "offer-1", status: "awaiting_worker", payloadHash: "other", careShift: { careRequestId: "request-1" } },
    ] as never);
    await expect(commitCareMatchLive(input)).rejects.toBeInstanceOf(IdempotencyKeyReusedError);

    vi.mocked(prisma.shiftOffer.findMany).mockResolvedValue([]);
    await commitCareMatchLive({ ...input, idempotencyKey: "tap-0002-abcd" });
    const hash = vi.mocked(prisma.shiftOffer.create).mock.calls[0][0].data.payloadHash;
    vi.mocked(prisma.shiftOffer.findMany).mockResolvedValue([
      { id: "offer-1", status: "withdrawn", payloadHash: hash, careShift: { careRequestId: "request-1" } },
    ] as never);
    await expect(commitCareMatchLive({ ...input, idempotencyKey: "tap-0002-abcd" })).rejects.toThrow("COMMITMENT_WITHDRAWN");
  });

  it("revokes the consent when the write fails, and replays when a concurrent tap won", async () => {
    vi.mocked(prisma.careRequest.create).mockRejectedValueOnce(new Error("db down"));
    await expect(commitCareMatchLive(input)).rejects.toThrow("db down");
    expect(revokeConsent).toHaveBeenCalledWith("consent-1", "participant-1");

    // Learn the payload hash a successful tap stores.
    await commitCareMatchLive({ ...input, idempotencyKey: "tap-hash-probe" });
    const hash = vi.mocked(prisma.shiftOffer.create).mock.calls[0][0].data.payloadHash;

    vi.clearAllMocks();
    const race = new Prisma.PrismaClientKnownRequestError("unique", { code: "P2002", clientVersion: "test" });
    vi.mocked(prisma.careRequest.create).mockRejectedValueOnce(race);
    vi.mocked(prisma.shiftOffer.findMany)
      .mockResolvedValueOnce([])
      .mockResolvedValue([
        { id: "offer-9", status: "awaiting_worker", payloadHash: hash, careShift: { careRequestId: "request-9" } },
      ] as never);
    const result = await commitCareMatchLive(input);
    expect(result).toMatchObject({ replayed: true, careRequestId: "request-9" });
    expect(revokeConsent).toHaveBeenCalledWith("consent-1", "participant-1");
  });

  it("refuses a time that has already started", async () => {
    await expect(commitCareMatchLive({ ...input, now: new Date("2027-01-09T00:00:00.000Z") })).rejects.toThrow("TIME_IN_PAST");
    expect(grantConsent).not.toHaveBeenCalled();
  });

  it("maps support types to care request types", () => {
    expect(requestTypeFor(["Personal care"])).toBe("personal_care");
    expect(requestTypeFor(["something unusual"])).toBe("other");
  });
});

describe("withdraw", () => {
  it("withdraws pending offers, cancels unassigned shifts and revokes the brief consent", async () => {
    vi.mocked(prisma.shiftOffer.findMany).mockResolvedValue([
      { id: "offer-1", status: "awaiting_worker", idempotencyKey: "cm:abc123:occ-1", careShiftId: "shift-1" },
    ] as never);
    vi.mocked(prisma.shiftOffer.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(revokeActiveConsentsForPurpose).mockResolvedValue(1);

    const result = await withdrawCareMatchCommitment({ participantId: "participant-1", careRequestId: "request-1" });
    expect(result).toEqual({ withdrawnOffers: 1, acceptedShiftsUnchanged: 0, consentsRevoked: 1 });
    expect(prisma.careShift.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "shift-1", workerProfileId: null } }),
    );
    expect(revokeActiveConsentsForPurpose).toHaveBeenCalledWith("participant-1", briefPurpose("abc123"));
  });

  it("leaves accepted shifts and their consent alone", async () => {
    vi.mocked(prisma.shiftOffer.findMany).mockResolvedValue([
      { id: "offer-1", status: "accepted", idempotencyKey: "cm:abc123:occ-1", careShiftId: "shift-1" },
      { id: "offer-2", status: "awaiting_worker", idempotencyKey: "cm:abc123:occ-2", careShiftId: "shift-2" },
    ] as never);
    vi.mocked(prisma.shiftOffer.updateMany).mockResolvedValue({ count: 1 } as never);
    const result = await withdrawCareMatchCommitment({ participantId: "participant-1", careRequestId: "request-1" });
    expect(result).toEqual({ withdrawnOffers: 1, acceptedShiftsUnchanged: 1, consentsRevoked: 0 });
    expect(prisma.careRequest.updateMany).not.toHaveBeenCalled();
  });

  it("only finds the participant's own requests", async () => {
    vi.mocked(prisma.shiftOffer.findMany).mockResolvedValue([]);
    await expect(withdrawCareMatchCommitment({ participantId: "someone-else", careRequestId: "request-1" })).rejects.toThrow("COMMITMENT_NOT_FOUND");
    expect(vi.mocked(prisma.shiftOffer.findMany).mock.calls[0][0]?.where).toMatchObject({ participantId: "someone-else" });
  });
});

describe("worker shift brief", () => {
  const offer = {
    participantId: "participant-1",
    status: "accepted",
    expiresAt: new Date("2027-01-08T07:00:00.000Z"),
    careShift: {
      endAt: new Date("2027-01-08T11:00:00.000Z"),
      organisationId: "org-1",
      accessRequirementsSnapshot: {
        shiftBrief: { fields: { preferred_name: "Alex", communication_summary: "AAC" }, consentPurpose: "care.shift_brief:abc" },
      },
    },
  };

  it("shows the brief only under active exact-purpose consent, and records a receipt", async () => {
    vi.mocked(prisma.shiftOffer.findFirst).mockResolvedValue(offer as never);
    vi.mocked(checkExactPurposeConsent).mockResolvedValue({ allowed: true, reason: "ok", consentRecordId: "consent-1" });
    const brief = await readShiftBriefForWorker({ offerId: "offer-1", workerUserId: "worker-user-1", now: NOW });
    expect(brief.allowed).toBe(true);
    expect(checkExactPurposeConsent).toHaveBeenCalledWith({
      subjectUserId: "participant-1",
      scope: "care.accessibility_share",
      purpose: "care.shift_brief:abc",
      grantedToOrganisationId: "org-1",
      requestedFields: ["preferred_name", "communication_summary"],
    });
    expect(recordDisclosureReceipt).toHaveBeenCalledWith(
      expect.objectContaining({ consentRecordId: "consent-1", fieldCategories: ["identity_contact", "communication_preferences"] }),
    );

    vi.mocked(checkExactPurposeConsent).mockResolvedValue({ allowed: false, reason: "revoked" });
    const denied = await readShiftBriefForWorker({ offerId: "offer-1", workerUserId: "worker-user-1", now: NOW });
    expect(denied.allowed).toBe(false);
  });

  it("expires when the shift ends, and is never shown to another worker", async () => {
    vi.mocked(prisma.shiftOffer.findFirst).mockResolvedValue(offer as never);
    const after = await readShiftBriefForWorker({ offerId: "offer-1", workerUserId: "worker-user-1", now: new Date("2027-01-08T12:00:00.000Z") });
    expect(after.allowed).toBe(false);
    expect(checkExactPurposeConsent).not.toHaveBeenCalled();

    vi.mocked(prisma.shiftOffer.findFirst).mockResolvedValue(null);
    const other = await readShiftBriefForWorker({ offerId: "offer-1", workerUserId: "other-worker", now: NOW });
    expect(other.allowed).toBe(false);
    expect(vi.mocked(prisma.shiftOffer.findFirst).mock.calls.at(-1)?.[0]?.where).toMatchObject({
      workerProfile: { userId: "other-worker", active: true },
    });
  });
});

describe("worker accept", () => {
  it("refuses an offer that would double-book the worker", async () => {
    vi.mocked(prisma.shiftOffer.findFirst).mockResolvedValue({
      id: "offer-1",
      workerProfileId: "worker-1",
      careShiftId: "shift-1",
      careShift: { startAt: new Date("2027-01-08T07:00:00Z"), endAt: new Date("2027-01-08T11:00:00Z") },
    } as never);
    vi.mocked(prisma.careShift.findFirst).mockResolvedValue({ id: "shift-other" } as never);
    await expect(workerAcceptShiftOffer({ offerId: "offer-1", workerUserId: "worker-user-1" })).rejects.toThrow(
      "SHIFT_OFFER_WORKER_CONFLICT",
    );
    expect(prisma.shiftOffer.updateMany).not.toHaveBeenCalled();
  });
});
