import { livekitConferencingAdapter } from "@/lib/connect/provider/livekit-conferencing-adapter";
import { mockConferencingAdapter } from "@/lib/connect/provider/mock-conferencing-adapter";
import type { VideoAdapter } from "@/lib/telehealth/video/video-adapter";

function resolveLiveKitAdapter() {
  const hasSecrets =
    Boolean(process.env.LIVEKIT_URL?.trim()) &&
    Boolean(process.env.LIVEKIT_API_KEY?.trim()) &&
    Boolean(process.env.LIVEKIT_API_SECRET?.trim());
  return hasSecrets ? livekitConferencingAdapter : mockConferencingAdapter;
}

/**
 * Legacy telehealth LiveKit adapter — delegates to Connect Conferencing provider.
 * Issues real short-lived LiveKit JWTs when secrets are present; otherwise mock.
 */
export const livekitVideoAdapter: VideoAdapter = {
  async createRoom({ roomId }) {
    return resolveLiveKitAdapter().createRoom({ roomId });
  },
  async getJoinToken({ roomId, userId, displayName }) {
    const bundle = await resolveLiveKitAdapter().issueAccessToken({
      roomId,
      userId,
      displayName,
      role: "participant",
    });
    return bundle.token;
  },
};
