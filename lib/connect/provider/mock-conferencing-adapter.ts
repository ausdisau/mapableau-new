import type {
  ConferencingProvider,
  CreateConferencingRoomInput,
  IssueConferencingTokenInput,
} from "@/lib/connect/provider/conferencing-provider";
import { DEFAULT_CONNECT_CAPABILITIES } from "@/lib/connect/provider/conferencing-provider";
import type { ConnectAccessTokenBundle } from "@/lib/connect/types";

const DEFAULT_TTL_SECONDS = 10 * 60;

/**
 * Accessible non-AI fallback. No external media plane; tokens are opaque mock
 * bearers for the Connect sandbox text/AAC room only.
 */
export const mockConferencingAdapter: ConferencingProvider = {
  id: "mock",

  getCapabilities() {
    return {
      ...DEFAULT_CONNECT_CAPABILITIES,
      // Mock plane has no real A/V tracks; UI shows placeholders + text/AAC.
      video: false,
      audio: false,
      text: true,
    };
  },

  async createRoom(input: CreateConferencingRoomInput) {
    return {
      joinUrl: `/connect/sandbox/${input.roomId}/room`,
      externalRoomId: input.roomId,
    };
  },

  async issueAccessToken(
    input: IssueConferencingTokenInput,
  ): Promise<ConnectAccessTokenBundle> {
    const ttl = input.ttlSeconds ?? DEFAULT_TTL_SECONDS;
    const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
    const token = `mock:${input.roomId}:${input.userId}:${input.role}:${expiresAt}`;
    return {
      token,
      expiresAt,
      provider: "mock",
      identity: input.userId,
      roomName: input.roomId,
      joinUrl: `/connect/sandbox/${input.roomId}/room`,
      e2eeRequired: true,
    };
  },

  async terminateRoom() {
    // No remote media resources to tear down in mock mode.
  },
};
