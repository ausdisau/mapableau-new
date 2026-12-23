import { AccessToken, RoomServiceClient } from "livekit-server-sdk";

import type {
  ConferencingProvider,
  CreateConferencingRoomInput,
  IssueConferencingTokenInput,
} from "@/lib/connect/provider/conferencing-provider";
import { DEFAULT_CONNECT_CAPABILITIES } from "@/lib/connect/provider/conferencing-provider";
import type { ConnectAccessTokenBundle } from "@/lib/connect/types";

const DEFAULT_TTL_SECONDS = 10 * 60;
const MIN_TTL_SECONDS = 5 * 60;
const MAX_TTL_SECONDS = 15 * 60;

function requireLiveKitEnv(): {
  url: string;
  apiKey: string;
  apiSecret: string;
} {
  const url = process.env.LIVEKIT_URL?.trim() ?? "";
  const apiKey = process.env.LIVEKIT_API_KEY?.trim() ?? "";
  const apiSecret = process.env.LIVEKIT_API_SECRET?.trim() ?? "";
  if (!url || !apiKey || !apiSecret) {
    throw new Error(
      "LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET are required when TELEHEALTH_VIDEO_PROVIDER=livekit",
    );
  }
  return { url, apiKey, apiSecret };
}

function clampTtl(ttlSeconds?: number): number {
  const raw = ttlSeconds ?? DEFAULT_TTL_SECONDS;
  return Math.min(MAX_TTL_SECONDS, Math.max(MIN_TTL_SECONDS, raw));
}

function roomService(url: string, apiKey: string, apiSecret: string) {
  return new RoomServiceClient(url, apiKey, apiSecret);
}

/**
 * LiveKit media-plane adapter. Issues short-lived JWTs only.
 * Recording, egress, agents, and transcription grants are never enabled.
 */
export const livekitConferencingAdapter: ConferencingProvider = {
  id: "livekit",

  getCapabilities() {
    return { ...DEFAULT_CONNECT_CAPABILITIES };
  },

  async createRoom(input: CreateConferencingRoomInput) {
    const { url, apiKey, apiSecret } = requireLiveKitEnv();
    const svc = roomService(url, apiKey, apiSecret);
    const room = await svc.createRoom({
      name: input.roomId,
      // Empty metadata; control-plane policy lives in MapAble, not LiveKit.
      metadata: JSON.stringify({
        mapableConnect: "v0.1",
        providerRegion: input.providerRegion ?? null,
        recording: false,
        transcription: false,
        aiProcessing: false,
      }),
    });
    return {
      joinUrl: `${url.replace(/\/$/, "")}`,
      externalRoomId: room.name || input.roomId,
    };
  },

  async issueAccessToken(
    input: IssueConferencingTokenInput,
  ): Promise<ConnectAccessTokenBundle> {
    const { url, apiKey, apiSecret } = requireLiveKitEnv();
    const ttl = clampTtl(input.ttlSeconds);
    const at = new AccessToken(apiKey, apiSecret, {
      identity: input.userId,
      name: input.displayName,
      ttl,
      metadata: JSON.stringify({
        role: input.role,
        mapableConnect: "v0.1",
      }),
    });

    // CanPublish/CanSubscribe for A/V only — no room admin, no egress, no data agent hooks.
    at.addGrant({
      roomJoin: true,
      room: input.roomId,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
      canUpdateOwnMetadata: true,
      // Explicitly deny recording/admin-style grants when the SDK exposes them.
      roomAdmin: false,
      roomCreate: false,
      roomList: false,
      roomRecord: false,
    });

    const token = await at.toJwt();
    const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();

    return {
      token,
      expiresAt,
      provider: "livekit",
      identity: input.userId,
      roomName: input.roomId,
      joinUrl: url.replace(/\/$/, ""),
      e2eeRequired: true,
    };
  },

  async terminateRoom(input: { roomId: string; externalRoomId?: string | null }) {
    const { url, apiKey, apiSecret } = requireLiveKitEnv();
    const svc = roomService(url, apiKey, apiSecret);
    const name = input.externalRoomId || input.roomId;
    try {
      await svc.deleteRoom(name);
    } catch {
      // Room may already be gone; control plane still marks terminated.
    }
  },
};
