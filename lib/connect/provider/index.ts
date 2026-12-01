import {
  getConnectMediaProvider,
  type ConferencingProvider,
} from "@/lib/connect/provider/conferencing-provider";
import { livekitConferencingAdapter } from "@/lib/connect/provider/livekit-conferencing-adapter";
import { mockConferencingAdapter } from "@/lib/connect/provider/mock-conferencing-adapter";

export {
  DEFAULT_CONNECT_CAPABILITIES,
  getConnectMediaProvider,
  type ConferencingProvider,
  type CreateConferencingRoomInput,
  type IssueConferencingTokenInput,
} from "@/lib/connect/provider/conferencing-provider";
export { livekitConferencingAdapter } from "@/lib/connect/provider/livekit-conferencing-adapter";
export { mockConferencingAdapter } from "@/lib/connect/provider/mock-conferencing-adapter";

/**
 * Resolve the active Connect media provider.
 * Falls back to mock when LiveKit is selected but secrets are missing,
 * so the synthetic sandbox always has an accessible non-AI path.
 */
export function getConferencingProvider(): ConferencingProvider {
  const id = getConnectMediaProvider();
  if (id === "livekit") {
    const hasSecrets =
      Boolean(process.env.LIVEKIT_URL?.trim()) &&
      Boolean(process.env.LIVEKIT_API_KEY?.trim()) &&
      Boolean(process.env.LIVEKIT_API_SECRET?.trim());
    if (!hasSecrets) return mockConferencingAdapter;
    return livekitConferencingAdapter;
  }
  return mockConferencingAdapter;
}
