/**
 * Shared edge ↔ origin header contract.
 * Keep names aligned with `lib/edge/cloudflare-headers.ts` in the Next app.
 */

export const MAPABLE_EDGE_HEADER = "x-mapable-edge";
export const MAPABLE_EDGE_VALUE = "cloudflare";
export const MAPABLE_CLIENT_IP_HEADER = "x-mapable-client-ip";
export const MAPABLE_EDGE_COLO_HEADER = "x-mapable-edge-colo";

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
]);

export function stripHopByHopHeaders(headers: Headers): Headers {
  const next = new Headers(headers);
  for (const name of HOP_BY_HOP) {
    next.delete(name);
  }
  return next;
}

export function readClientIp(headers: Headers): string | null {
  const cf =
    headers.get("cf-connecting-ip")?.trim() ||
    headers.get("CF-Connecting-IP")?.trim();
  if (cf) return cf;
  const xff = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return xff || null;
}
