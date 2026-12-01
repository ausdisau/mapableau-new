import { beforeEach, describe, expect, it, vi } from "vitest";

const createAudit = vi.fn();
const evaluateAuthority = vi.fn();
let conferencingEnabled = true;

const roomStore = new Map<string, Record<string, unknown>>();
const participantsByRoom = new Map<string, Array<Record<string, unknown>>>();
const events: Array<Record<string, unknown>> = [];
const messages: Array<Record<string, unknown>> = [];

vi.mock("@/lib/config/connect-conferencing", () => ({
  isConnectConferencingEnabled: () => conferencingEnabled,
}));

vi.mock("@/lib/audit/audit-event-service", () => ({
  createAuditEvent: (...args: unknown[]) => createAudit(...args),
}));

vi.mock("@/lib/authority/authority-decision-service", () => ({
  evaluateAuthorityDecision: (...args: unknown[]) => evaluateAuthority(...args),
}));

vi.mock("@/lib/connect/provider", () => ({
  getConferencingProvider: () => ({
    id: "mock",
    getCapabilities: () => ({
      recording: false,
      transcription: false,
      aiProcessing: false,
      video: false,
      audio: false,
      text: true,
    }),
    createRoom: async ({ roomId }: { roomId: string }) => ({
      joinUrl: `/connect/sandbox/${roomId}/room`,
      externalRoomId: roomId,
    }),
    issueAccessToken: async (input: {
      roomId: string;
      userId: string;
      role: string;
    }) => ({
      token: `mock:${input.roomId}:${input.userId}`,
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
      provider: "mock" as const,
      identity: input.userId,
      roomName: input.roomId,
      joinUrl: `/connect/sandbox/${input.roomId}/room`,
      e2eeRequired: true as const,
    }),
    terminateRoom: async () => undefined,
  }),
}));

vi.mock("@/lib/prisma", () => {
  const telehealthVideoRoom = {
    create: vi.fn(async ({ data, include }: { data: Record<string, unknown>; include?: unknown }) => {
      const id = "session-1";
      const participants = (
        (data.participants as { create?: Array<Record<string, unknown>> })
          ?.create ?? []
      ).map((p, i) => ({ id: `p-${i}`, roomId: id, ...p }));
      const room = {
        id,
        appointmentId: null,
        bookingId: null,
        provider: data.provider,
        externalRoomId: null,
        status: data.status ?? "scheduled",
        expiresAt: data.expiresAt ?? null,
        createdAt: new Date(),
        policyKind: data.policyKind,
        sessionMode: data.sessionMode,
        waitingState: data.waitingState,
        participantSubjectId: data.participantSubjectId,
        scenarioId: data.scenarioId,
        providerRegion: data.providerRegion ?? null,
        recordingEnabled: false,
        transcriptionEnabled: false,
        aiProcessingEnabled: false,
        turnTakingSeconds: data.turnTakingSeconds,
        responseTimeSeconds: data.responseTimeSeconds,
        lowBandwidth: data.lowBandwidth ?? false,
        reconnectTokenHash: data.reconnectTokenHash,
        createdById: data.createdById,
        participants,
      };
      roomStore.set(id, room);
      participantsByRoom.set(id, participants);
      void include;
      return room;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const room = roomStore.get(where.id);
      if (!room) throw new Error("missing");
      Object.assign(room, data);
      return room;
    }),
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
      const room = roomStore.get(where.id);
      if (!room) return null;
      return {
        ...room,
        participants: participantsByRoom.get(where.id) ?? [],
      };
    }),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
      const room = roomStore.get(where.id);
      if (!room) throw new Error("missing");
      return {
        ...room,
        participants: participantsByRoom.get(where.id) ?? [],
      };
    }),
  };

  const telehealthRoomParticipant = {
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const list = participantsByRoom.get(String(data.roomId)) ?? [];
      const row = { id: `p-${list.length}`, ...data };
      list.push(row);
      participantsByRoom.set(String(data.roomId), list);
      return row;
    }),
    updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      const list = participantsByRoom.get(String(where.roomId)) ?? [];
      for (const p of list) {
        if (!where.userId || p.userId === where.userId) Object.assign(p, data);
      }
      return { count: list.length };
    }),
  };

  const telehealthRoomEvent = {
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      events.push(data);
      return { id: `e-${events.length}`, ...data };
    }),
  };

  const telehealthRecordingConsent = {
    upsert: vi.fn(async () => ({ id: "c1" })),
  };

  const connectSessionChatMessage = {
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = {
        id: `m-${messages.length + 1}`,
        createdAt: new Date(),
        ...data,
      };
      messages.push(row);
      return row;
    }),
    findMany: vi.fn(async () => messages),
  };

  return {
    prisma: {
      telehealthVideoRoom,
      telehealthRoomParticipant,
      telehealthRoomEvent,
      telehealthRecordingConsent,
      connectSessionChatMessage,
    },
  };
});

import {
  admitParticipant,
  createSandboxSession,
  issueConnectAccessToken,
  joinSandboxAsCounterpart,
  revokeSessionConsentAndTerminate,
} from "@/lib/connect/session-service";

describe("Connect session service", () => {
  beforeEach(() => {
    conferencingEnabled = true;
    createAudit.mockReset();
    evaluateAuthority.mockReset();
    createAudit.mockResolvedValue(undefined);
    evaluateAuthority.mockResolvedValue({ allowed: true });
    roomStore.clear();
    participantsByRoom.clear();
    events.length = 0;
    messages.length = 0;
  });

  it("creates a synthetic sandbox session with recording off", async () => {
    const result = await createSandboxSession({
      actorUserId: "user-1",
      scenarioId: "one-to-one-clinical-mock",
    });
    expect(result.session.sessionMode).toBe("synthetic_sandbox");
    expect(result.session.recordingEnabled).toBe(false);
    expect(result.session.aiProcessingEnabled).toBe(false);
    expect(result.reconnectToken).toBeTruthy();
    expect(createAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "connect.session.sandbox_created",
      }),
    );
  });

  it("throws when flag is off", async () => {
    conferencingEnabled = false;
    await expect(
      createSandboxSession({
        actorUserId: "user-1",
        scenarioId: "one-to-one-clinical-mock",
      }),
    ).rejects.toThrow("CONNECT_CONFERENCING_DISABLED");
  });

  it("admits after counterpart join and issues token", async () => {
    await createSandboxSession({
      actorUserId: "user-1",
      scenarioId: "aac-extended-telecare",
    });
    await joinSandboxAsCounterpart({
      sessionId: "session-1",
      actorUserId: "user-1",
    });
    const admitted = await admitParticipant({
      sessionId: "session-1",
      actorUserId: "user-1",
      targetUserId: "user-1",
    });
    expect(admitted.waitingState).toBe("admitted");

    const token = await issueConnectAccessToken({
      sessionId: "session-1",
      actorUserId: "user-1",
    });
    expect(token.provider).toBe("mock");
    expect(token.token).toContain("mock:session-1");
  });

  it("terminates on consent revocation", async () => {
    await createSandboxSession({
      actorUserId: "user-1",
      scenarioId: "low-bandwidth-reconnect",
    });
    const session = await revokeSessionConsentAndTerminate({
      sessionId: "session-1",
      actorUserId: "user-1",
    });
    expect(session.waitingState).toBe("terminated");
    expect(createAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "connect.session.consent_revoked",
      }),
    );
  });
});
