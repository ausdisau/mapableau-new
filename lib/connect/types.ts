/**
 * MapAble Connect Conferencing shared types (v0.1).
 * Session roles are room-scoped; platform RBAC remains User / UserRoleAssignment.
 */

export const CONNECT_POLICY_KINDS = [
  "clinical",
  "telecare",
  "community",
] as const;
export type ConnectPolicyKind = (typeof CONNECT_POLICY_KINDS)[number];

export const CONNECT_SESSION_MODES = ["synthetic_sandbox"] as const;
export type ConnectSessionMode = (typeof CONNECT_SESSION_MODES)[number];

export const CONNECT_PARTICIPANT_ROLES = [
  "participant",
  "practitioner",
  "support_worker",
  "interpreter",
  "authorised_supporter",
] as const;
export type ConnectParticipantRole = (typeof CONNECT_PARTICIPANT_ROLES)[number];

export const CONNECT_WAITING_STATES = [
  "waiting",
  "admitted",
  "in_session",
  "terminated",
] as const;
export type ConnectWaitingState = (typeof CONNECT_WAITING_STATES)[number];

export const CONNECT_MEDIA_PROVIDERS = ["livekit", "mock"] as const;
export type ConnectMediaProvider = (typeof CONNECT_MEDIA_PROVIDERS)[number];

export type ConnectProviderCapabilities = Readonly<{
  recording: false;
  transcription: false;
  aiProcessing: false;
  video: boolean;
  audio: boolean;
  text: boolean;
}>;

export type ConnectAccessTokenBundle = Readonly<{
  token: string;
  expiresAt: string;
  provider: ConnectMediaProvider;
  identity: string;
  roomName: string;
  joinUrl: string;
  e2eeRequired: true;
}>;

export type ConnectTurnTakingConfig = Readonly<{
  /** Seconds a speaker holds the floor before a gentle prompt. */
  turnSeconds: number;
  /** Extra seconds allowed before a communication-repair prompt. */
  responseSeconds: number;
  repairPrompts: readonly string[];
}>;
