import { mockConferencingAdapter } from "@/lib/connect/provider/mock-conferencing-adapter";
import type { VideoAdapter } from "@/lib/telehealth/video/video-adapter";

/**
 * Legacy telehealth mock adapter — delegates to Connect Conferencing mock provider.
 * Join URL kept under /telehealth/mock for Virtual Care Hub compatibility.
 */
export const mockVideoAdapter: VideoAdapter = {
  async createRoom({ roomId }) {
    return {
      joinUrl: `/telehealth/mock/${roomId}`,
      externalRoomId: roomId,
    };
  },
  async getJoinToken({ roomId, userId, displayName }) {
    const bundle = await mockConferencingAdapter.issueAccessToken({
      roomId,
      userId,
      displayName,
      role: "participant",
    });
    return bundle.token;
  },
};
