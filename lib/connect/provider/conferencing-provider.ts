import type {
  ConnectAccessTokenBundle,
  ConnectMediaProvider,
  ConnectParticipantRole,
  ConnectProviderCapabilities,
} from "@/lib/connect/types";

export type CreateConferencingRoomInput = Readonly<{
  roomId: string;
  displayName?: string;
  /** Reserved for future AU self-hosted LiveKit via ProviderCloud. */
  providerRegion?: string | null;
}>;

export type IssueConferencingTokenInput = Readonly<{
  roomId: string;
  userId: string;
  displayName: string;
  role: ConnectParticipantRole;
  /** Token TTL in seconds (default adapter-specific, typically 5–15 min). */
  ttlSeconds?: number;
}>;

export type ConferencingProvider = {
  readonly id: ConnectMediaProvider;
  getCapabilities(): ConnectProviderCapabilities;
  createRoom(
    input: CreateConferencingRoomInput,
  ): Promise<{ joinUrl: string; externalRoomId: string }>;
  issueAccessToken(
    input: IssueConferencingTokenInput,
  ): Promise<ConnectAccessTokenBundle>;
  terminateRoom(input: { roomId: string; externalRoomId?: string | null }): Promise<void>;
};

export function getConnectMediaProvider(): ConnectMediaProvider {
  const v = (process.env.TELEHEALTH_VIDEO_PROVIDER ?? "mock").toLowerCase();
  if (v === "livekit") return "livekit";
  // jitsi remains supported by telehealth wrappers but Connect v0.1 uses mock fallback
  return "mock";
}

export const DEFAULT_CONNECT_CAPABILITIES: ConnectProviderCapabilities = {
  recording: false,
  transcription: false,
  aiProcessing: false,
  video: true,
  audio: true,
  text: true,
};
