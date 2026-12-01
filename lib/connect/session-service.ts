import { createHash, randomBytes } from "crypto";

import { createAuditEvent } from "@/lib/audit/audit-event-service";
import { evaluateAuthorityDecision } from "@/lib/authority/authority-decision-service";
import { isConnectConferencingEnabled } from "@/lib/config/connect-conferencing";
import { getConferencingProvider } from "@/lib/connect/provider";
import {
  assertRoleAllowedInPolicy,
  getSessionPolicy,
} from "@/lib/connect/policy/session-policies";
import {
  getSandboxScenario,
  type ConnectSandboxScenario,
} from "@/lib/connect/sandbox/scenarios";
import type {
  ConnectAccessTokenBundle,
  ConnectParticipantRole,
  ConnectPolicyKind,
  ConnectWaitingState,
} from "@/lib/connect/types";
import { prisma } from "@/lib/prisma";

export class ConnectSessionError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "ConnectSessionError";
    this.status = status;
  }
}

function hashReconnectToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function assertEnabled() {
  if (!isConnectConferencingEnabled()) {
    throw new ConnectSessionError("CONNECT_CONFERENCING_DISABLED", 404);
  }
}

async function recordRoomEvent(
  roomId: string,
  eventType: string,
  actorId?: string,
) {
  await prisma.telehealthRoomEvent.create({
    data: { roomId, eventType, actorId },
  });
}

export type ConnectSessionSnapshot = {
  id: string;
  status: string;
  waitingState: ConnectWaitingState;
  policyKind: ConnectPolicyKind;
  sessionMode: "synthetic_sandbox";
  scenarioId: string | null;
  provider: string;
  lowBandwidth: boolean;
  recordingEnabled: false;
  transcriptionEnabled: false;
  aiProcessingEnabled: false;
  turnTakingSeconds: number;
  responseTimeSeconds: number;
  policyNotice: string;
  participants: Array<{
    userId: string;
    role: ConnectParticipantRole;
    displayName: string | null;
    waitingStatus: string | null;
    identityVisible: boolean;
  }>;
  joinUrl: string;
};

function toSnapshot(
  room: {
    id: string;
    status: string;
    waitingState: string | null;
    policyKind: string | null;
    sessionMode: string | null;
    scenarioId: string | null;
    provider: string;
    lowBandwidth: boolean;
    turnTakingSeconds: number | null;
    responseTimeSeconds: number | null;
    participants: Array<{
      userId: string;
      role: string;
      displayName: string | null;
      waitingStatus: string | null;
      identityVisible: boolean;
    }>;
  },
): ConnectSessionSnapshot {
  const policyKind = (room.policyKind ?? "community") as ConnectPolicyKind;
  const policy = getSessionPolicy(policyKind);
  return {
    id: room.id,
    status: room.status,
    waitingState: (room.waitingState ?? "waiting") as ConnectWaitingState,
    policyKind,
    sessionMode: "synthetic_sandbox",
    scenarioId: room.scenarioId,
    provider: room.provider,
    lowBandwidth: room.lowBandwidth,
    recordingEnabled: false,
    transcriptionEnabled: false,
    aiProcessingEnabled: false,
    turnTakingSeconds:
      room.turnTakingSeconds ?? policy.defaultTurnTaking.turnSeconds,
    responseTimeSeconds:
      room.responseTimeSeconds ?? policy.defaultTurnTaking.responseSeconds,
    policyNotice: policy.policyNotice,
    participants: room.participants.map((p) => ({
      userId: p.userId,
      role: p.role as ConnectParticipantRole,
      displayName: p.displayName,
      waitingStatus: p.waitingStatus,
      identityVisible: p.identityVisible,
    })),
    joinUrl: `/connect/sandbox/${room.id}/room`,
  };
}

/**
 * Create a synthetic one-to-one Connect Conferencing sandbox session.
 * No live clinical records. Recording / AI remain hard-off.
 */
export async function createSandboxSession(input: {
  actorUserId: string;
  scenarioId: string;
  /** Optional ProviderCloud / AU LiveKit region hint (future). */
  providerRegion?: string | null;
}): Promise<{
  session: ConnectSessionSnapshot;
  reconnectToken: string;
  scenario: ConnectSandboxScenario;
}> {
  assertEnabled();
  const scenario = getSandboxScenario(input.scenarioId);
  if (!scenario) {
    throw new ConnectSessionError("Unknown sandbox scenario", 404);
  }

  const policy = getSessionPolicy(scenario.policyKind);
  assertRoleAllowedInPolicy(scenario.policyKind, "participant");
  assertRoleAllowedInPolicy(scenario.policyKind, scenario.counterpartRole);

  const provider = getConferencingProvider();
  const reconnectToken = randomBytes(24).toString("base64url");

  const room = await prisma.telehealthVideoRoom.create({
    data: {
      provider: provider.id,
      status: "scheduled",
      waitingState: "waiting",
      policyKind: scenario.policyKind,
      sessionMode: "synthetic_sandbox",
      scenarioId: scenario.id,
      participantSubjectId: input.actorUserId,
      providerRegion: input.providerRegion ?? null,
      recordingEnabled: false,
      transcriptionEnabled: false,
      aiProcessingEnabled: false,
      turnTakingSeconds: scenario.turnTaking.turnSeconds,
      responseTimeSeconds: scenario.turnTaking.responseSeconds,
      lowBandwidth: scenario.lowBandwidth,
      reconnectTokenHash: hashReconnectToken(reconnectToken),
      createdById: input.actorUserId,
      expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
      participants: {
        create: [
          {
            userId: input.actorUserId,
            role: "participant",
            displayName: scenario.participantDisplayName,
            waitingStatus: "waiting",
            identityVisible: true,
            cameraDefaultOff: scenario.lowBandwidth,
            micDefaultOff: scenario.lowBandwidth,
          },
        ],
      },
    },
    include: { participants: true },
  });

  const external = await provider.createRoom({
    roomId: room.id,
    providerRegion: input.providerRegion,
  });

  await prisma.telehealthVideoRoom.update({
    where: { id: room.id },
    data: { externalRoomId: external.externalRoomId },
  });

  await recordRoomEvent(room.id, "connect.sandbox_created", input.actorUserId);
  await createAuditEvent({
    actorUserId: input.actorUserId,
    action: "connect.session.sandbox_created",
    entityType: "TelehealthVideoRoom",
    entityId: room.id,
    participantId: input.actorUserId,
    metadata: {
      scenarioId: scenario.id,
      policyKind: scenario.policyKind,
      provider: provider.id,
      recordingEnabled: false,
      transcriptionEnabled: false,
      aiProcessingEnabled: false,
      mode: "synthetic_sandbox",
    },
  });

  const refreshed = await prisma.telehealthVideoRoom.findUniqueOrThrow({
    where: { id: room.id },
    include: { participants: true },
  });

  return {
    session: toSnapshot(refreshed),
    reconnectToken,
    scenario,
  };
}

/**
 * Join sandbox as the counterpart role (practitioner / support worker / etc.).
 * Synthetic only — same authenticated actor may assume the counterpart seat for demo.
 */
export async function joinSandboxAsCounterpart(input: {
  sessionId: string;
  actorUserId: string;
  displayName?: string;
}): Promise<ConnectSessionSnapshot> {
  assertEnabled();
  const room = await prisma.telehealthVideoRoom.findUnique({
    where: { id: input.sessionId },
    include: { participants: true },
  });
  if (!room || room.sessionMode !== "synthetic_sandbox") {
    throw new ConnectSessionError("Sandbox session not found", 404);
  }
  if (room.waitingState === "terminated" || room.status === "terminated") {
    throw new ConnectSessionError("Session terminated", 410);
  }

  const scenario = room.scenarioId
    ? getSandboxScenario(room.scenarioId)
    : undefined;
  const counterpartRole =
    scenario?.counterpartRole ?? ("practitioner" as ConnectParticipantRole);
  const policyKind = (room.policyKind ?? "community") as ConnectPolicyKind;
  assertRoleAllowedInPolicy(policyKind, counterpartRole);

  const counterpartUserId = `${input.actorUserId}::counterpart`;
  const existing = room.participants.find((p) => p.role === counterpartRole);
  if (!existing) {
    await prisma.telehealthRoomParticipant.create({
      data: {
        roomId: room.id,
        userId: counterpartUserId,
        role: counterpartRole,
        displayName:
          input.displayName ??
          scenario?.counterpartDisplayName ??
          "Counterpart (synthetic)",
        waitingStatus: "waiting",
        identityVisible: true,
      },
    });
  }

  await recordRoomEvent(room.id, "connect.counterpart_joined", input.actorUserId);
  await createAuditEvent({
    actorUserId: input.actorUserId,
    action: "connect.session.counterpart_joined",
    entityType: "TelehealthVideoRoom",
    entityId: room.id,
    participantId: room.participantSubjectId,
    metadata: { role: counterpartRole, synthetic: true },
  });

  const refreshed = await prisma.telehealthVideoRoom.findUniqueOrThrow({
    where: { id: room.id },
    include: { participants: true },
  });
  return toSnapshot(refreshed);
}

export async function getConnectSession(
  sessionId: string,
  actorUserId: string,
): Promise<ConnectSessionSnapshot> {
  assertEnabled();
  const room = await prisma.telehealthVideoRoom.findUnique({
    where: { id: sessionId },
    include: { participants: true },
  });
  if (!room) throw new ConnectSessionError("Session not found", 404);

  const allowed =
    room.createdById === actorUserId ||
    room.participantSubjectId === actorUserId ||
    room.participants.some(
      (p) =>
        p.userId === actorUserId ||
        p.userId.startsWith(`${actorUserId}::`),
    );
  if (!allowed) {
    throw new ConnectSessionError("Forbidden", 403);
  }
  return toSnapshot(room);
}

export async function acknowledgeSessionConsent(input: {
  sessionId: string;
  actorUserId: string;
}): Promise<ConnectSessionSnapshot> {
  assertEnabled();
  const room = await getRoomOrThrow(input.sessionId);
  assertActorInSession(room, input.actorUserId);

  await prisma.telehealthRecordingConsent.upsert({
    where: {
      roomId_userId: {
        roomId: room.id,
        userId: input.actorUserId,
      },
    },
    create: {
      roomId: room.id,
      userId: input.actorUserId,
      // Recording remains off; this row stores participation acknowledgement.
      consented: false,
    },
    update: {},
  });

  await recordRoomEvent(
    room.id,
    "connect.session_consent_acknowledged",
    input.actorUserId,
  );
  await createAuditEvent({
    actorUserId: input.actorUserId,
    action: "connect.session.consent_acknowledged",
    entityType: "TelehealthVideoRoom",
    entityId: room.id,
    participantId: room.participantSubjectId,
    metadata: {
      recordingEnabled: false,
      transcriptionEnabled: false,
      aiProcessingEnabled: false,
      purpose: "sandbox_participation",
    },
  });

  return getConnectSession(input.sessionId, input.actorUserId);
}

export async function revokeSessionConsentAndTerminate(input: {
  sessionId: string;
  actorUserId: string;
}): Promise<ConnectSessionSnapshot> {
  assertEnabled();
  await terminateConnectSession({
    sessionId: input.sessionId,
    actorUserId: input.actorUserId,
    reason: "consent_revoked",
  });
  await createAuditEvent({
    actorUserId: input.actorUserId,
    action: "connect.session.consent_revoked",
    entityType: "TelehealthVideoRoom",
    entityId: input.sessionId,
    metadata: { terminated: true },
  });
  return getConnectSession(input.sessionId, input.actorUserId);
}

export async function admitParticipant(input: {
  sessionId: string;
  actorUserId: string;
  targetUserId: string;
}): Promise<ConnectSessionSnapshot> {
  assertEnabled();
  const room = await getRoomOrThrow(input.sessionId);
  if (room.waitingState === "terminated") {
    throw new ConnectSessionError("Session terminated", 410);
  }

  const actorMembership = findActorMembership(room, input.actorUserId);
  const policy = getSessionPolicy(
    (room.policyKind ?? "community") as ConnectPolicyKind,
  );

  const isSandboxCreator =
    room.sessionMode === "synthetic_sandbox" &&
    room.createdById === input.actorUserId;
  const roleMayAdmit =
    actorMembership &&
    policy.admitRoles.includes(actorMembership.role as ConnectParticipantRole);

  // Prefer counterpart seat role when the same actor holds multiple synthetic seats.
  const counterpartSeat = room.participants.find(
    (p) =>
      p.userId.startsWith(`${input.actorUserId}::`) &&
      policy.admitRoles.includes(p.role as ConnectParticipantRole),
  );
  const counterpartMayAdmit = Boolean(counterpartSeat);

  if (!isSandboxCreator && !roleMayAdmit && !counterpartMayAdmit) {
    throw new ConnectSessionError("Role may not admit participants", 403);
  }

  // Synthetic sandbox: creator has self-authority. Future live sessions use evaluateAuthorityDecision.
  if (room.sessionMode !== "synthetic_sandbox" && room.participantSubjectId) {
    const decision = await evaluateAuthorityDecision({
      participantId: room.participantSubjectId,
      actorUserId: input.actorUserId,
      domain: policy.authorityDomain,
      action: "admit_session",
      consentScopes: [policy.consentScope],
      purpose: "connect_conferencing_admit",
    });
    if (!decision.allowed) {
      throw new ConnectSessionError("Authority denied", 403);
    }
  }

  await prisma.telehealthRoomParticipant.updateMany({
    where: { roomId: room.id, userId: input.targetUserId },
    data: { waitingStatus: "admitted", joinedAt: new Date() },
  });
  await prisma.telehealthVideoRoom.update({
    where: { id: room.id },
    data: { waitingState: "admitted", status: "in_session" },
  });

  await recordRoomEvent(room.id, "connect.participant_admitted", input.actorUserId);
  await createAuditEvent({
    actorUserId: input.actorUserId,
    action: "connect.session.admitted",
    entityType: "TelehealthVideoRoom",
    entityId: room.id,
    participantId: room.participantSubjectId,
    metadata: { targetUserId: input.targetUserId },
  });

  return getConnectSession(input.sessionId, input.actorUserId);
}

export async function issueConnectAccessToken(input: {
  sessionId: string;
  actorUserId: string;
  role?: ConnectParticipantRole;
}): Promise<ConnectAccessTokenBundle> {
  assertEnabled();
  const room = await getRoomOrThrow(input.sessionId);
  if (room.waitingState === "terminated" || room.status === "terminated") {
    throw new ConnectSessionError("Session terminated", 410);
  }
  if (room.recordingEnabled || room.transcriptionEnabled || room.aiProcessingEnabled) {
    throw new ConnectSessionError(
      "Recording, transcription, and AI processing are disabled",
      403,
    );
  }

  const membership = findActorMembership(room, input.actorUserId);
  if (!membership && room.createdById !== input.actorUserId) {
    throw new ConnectSessionError("Not a participant", 403);
  }

  const role =
    input.role ??
    ((membership?.role as ConnectParticipantRole | undefined) ?? "participant");
  const displayName =
    membership?.displayName ??
    (role === "participant" ? "Participant" : "Counterpart");

  if (room.waitingState === "waiting" && role === "participant") {
    // Participant may obtain a waiting-room token; media join still gated by UI on admit.
  }

  const provider = getConferencingProvider();
  const token = await provider.issueAccessToken({
    roomId: room.id,
    userId: membership?.userId ?? input.actorUserId,
    displayName,
    role,
  });

  await recordRoomEvent(room.id, "connect.token_issued", input.actorUserId);
  await createAuditEvent({
    actorUserId: input.actorUserId,
    action: "connect.session.token_issued",
    entityType: "TelehealthVideoRoom",
    entityId: room.id,
    participantId: room.participantSubjectId,
    metadata: {
      provider: token.provider,
      expiresAt: token.expiresAt,
      role,
    },
  });

  if (room.waitingState === "admitted") {
    await prisma.telehealthVideoRoom.update({
      where: { id: room.id },
      data: { waitingState: "in_session", status: "in_session" },
    });
  }

  return token;
}

export async function terminateConnectSession(input: {
  sessionId: string;
  actorUserId: string;
  reason?: string;
}): Promise<void> {
  assertEnabled();
  const room = await getRoomOrThrow(input.sessionId);
  const membership = findActorMembership(room, input.actorUserId);
  const policy = getSessionPolicy(
    (room.policyKind ?? "community") as ConnectPolicyKind,
  );

  const mayTerminate =
    room.createdById === input.actorUserId ||
    (membership &&
      policy.terminateRoles.includes(
        membership.role as ConnectParticipantRole,
      ));
  if (!mayTerminate) {
    throw new ConnectSessionError("Role may not terminate session", 403);
  }

  const provider = getConferencingProvider();
  await provider.terminateRoom({
    roomId: room.id,
    externalRoomId: room.externalRoomId,
  });

  await prisma.telehealthVideoRoom.update({
    where: { id: room.id },
    data: {
      waitingState: "terminated",
      status: "terminated",
      reconnectTokenHash: null,
    },
  });
  await prisma.telehealthRoomParticipant.updateMany({
    where: { roomId: room.id },
    data: { waitingStatus: "terminated" },
  });

  await recordRoomEvent(room.id, "connect.session_terminated", input.actorUserId);
  await createAuditEvent({
    actorUserId: input.actorUserId,
    action: "connect.session.terminated",
    entityType: "TelehealthVideoRoom",
    entityId: room.id,
    participantId: room.participantSubjectId,
    metadata: { reason: input.reason ?? "user_terminated" },
  });
}

export async function reconnectWithToken(input: {
  sessionId: string;
  actorUserId: string;
  reconnectToken: string;
}): Promise<ConnectAccessTokenBundle> {
  assertEnabled();
  const room = await getRoomOrThrow(input.sessionId);
  if (room.waitingState === "terminated" || room.status === "terminated") {
    throw new ConnectSessionError("Session terminated", 410);
  }
  if (!room.reconnectTokenHash) {
    throw new ConnectSessionError("Reconnect not available", 400);
  }
  const hash = hashReconnectToken(input.reconnectToken);
  if (hash !== room.reconnectTokenHash) {
    throw new ConnectSessionError("Invalid reconnect token", 403);
  }

  await recordRoomEvent(room.id, "connect.reconnected", input.actorUserId);
  await createAuditEvent({
    actorUserId: input.actorUserId,
    action: "connect.session.reconnected",
    entityType: "TelehealthVideoRoom",
    entityId: room.id,
    participantId: room.participantSubjectId,
  });

  return issueConnectAccessToken({
    sessionId: input.sessionId,
    actorUserId: input.actorUserId,
  });
}

export async function postSessionChatMessage(input: {
  sessionId: string;
  actorUserId: string;
  body: string;
  viaAac?: boolean;
}) {
  assertEnabled();
  const room = await getRoomOrThrow(input.sessionId);
  assertActorInSession(room, input.actorUserId);
  if (room.waitingState === "terminated") {
    throw new ConnectSessionError("Session terminated", 410);
  }
  const body = input.body.trim().slice(0, 2000);
  if (!body) throw new ConnectSessionError("Message body required", 400);

  const message = await prisma.connectSessionChatMessage.create({
    data: {
      roomId: room.id,
      senderId: input.actorUserId,
      body,
      viaAac: Boolean(input.viaAac),
    },
  });

  await recordRoomEvent(room.id, "connect.chat_message", input.actorUserId);
  return message;
}

export async function listSessionChatMessages(
  sessionId: string,
  actorUserId: string,
) {
  assertEnabled();
  const room = await getRoomOrThrow(sessionId);
  assertActorInSession(room, actorUserId);
  return prisma.connectSessionChatMessage.findMany({
    where: { roomId: sessionId },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
}

export async function updateTurnTaking(input: {
  sessionId: string;
  actorUserId: string;
  turnTakingSeconds: number;
  responseTimeSeconds: number;
}): Promise<ConnectSessionSnapshot> {
  assertEnabled();
  const room = await getRoomOrThrow(input.sessionId);
  assertActorInSession(room, input.actorUserId);

  const turnTakingSeconds = Math.min(
    600,
    Math.max(30, Math.floor(input.turnTakingSeconds)),
  );
  const responseTimeSeconds = Math.min(
    900,
    Math.max(turnTakingSeconds, Math.floor(input.responseTimeSeconds)),
  );

  await prisma.telehealthVideoRoom.update({
    where: { id: room.id },
    data: { turnTakingSeconds, responseTimeSeconds },
  });
  await recordRoomEvent(room.id, "connect.turn_taking_updated", input.actorUserId);

  return getConnectSession(input.sessionId, input.actorUserId);
}

type RoomWithParticipants = Awaited<ReturnType<typeof getRoomOrThrow>>;

async function getRoomOrThrow(sessionId: string) {
  const room = await prisma.telehealthVideoRoom.findUnique({
    where: { id: sessionId },
    include: { participants: true },
  });
  if (!room) throw new ConnectSessionError("Session not found", 404);
  return room;
}

function findActorMembership(
  room: RoomWithParticipants,
  actorUserId: string,
) {
  return room.participants.find(
    (p) =>
      p.userId === actorUserId || p.userId.startsWith(`${actorUserId}::`),
  );
}

function assertActorInSession(
  room: RoomWithParticipants,
  actorUserId: string,
) {
  const allowed =
    room.createdById === actorUserId ||
    room.participantSubjectId === actorUserId ||
    Boolean(findActorMembership(room, actorUserId));
  if (!allowed) throw new ConnectSessionError("Forbidden", 403);
}
