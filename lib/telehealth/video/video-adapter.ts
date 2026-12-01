import {
  getConnectMediaProvider,
  getConferencingProvider,
} from "@/lib/connect/provider";
import type { ConnectMediaProvider } from "@/lib/connect/types";

/** @deprecated Prefer Connect Conferencing provider (`lib/connect/provider`). */
export type VideoProvider = "jitsi" | "livekit" | "mock";

/** @deprecated Prefer `ConferencingProvider` from `@/lib/connect/provider`. */
export interface VideoAdapter {
  createRoom(input: {
    roomId: string;
    appointmentId?: string;
  }): Promise<{ joinUrl: string; externalRoomId: string }>;
  getJoinToken(input: {
    roomId: string;
    userId: string;
    displayName: string;
  }): Promise<string>;
}

/**
 * Resolve telehealth video provider.
 * Connect Conferencing uses livekit|mock; jitsi remains a legacy telehealth option.
 */
export function getVideoProvider(): VideoProvider {
  const v = process.env.TELEHEALTH_VIDEO_PROVIDER ?? "mock";
  if (v === "jitsi" || v === "livekit") return v;
  return "mock";
}

/** Thin adapter wrapping Connect provider for legacy telehealth callers. */
export function getConnectBackedVideoAdapter(): VideoAdapter {
  const provider = getConferencingProvider();
  return {
    async createRoom({ roomId }) {
      return provider.createRoom({ roomId });
    },
    async getJoinToken({ roomId, userId, displayName }) {
      const token = await provider.issueAccessToken({
        roomId,
        userId,
        displayName,
        role: "participant",
      });
      return token.token;
    },
  };
}

export function getActiveConnectMediaProvider(): ConnectMediaProvider {
  return getConnectMediaProvider();
}
