/**
 * Shared edge ↔ origin header contract.
 * Keep names aligned with `lib/edge/cloudflare-headers.ts` in the Next app.
 */

export const MAPABLE_EDGE_HEADER = "x-mapable-edge";
export const MAPABLE_EDGE_VALUE = "cloudflare";
export const MAPABLE_CLIENT_IP_HEADER = "x-mapable-client-ip";
export const MAPABLE_EDGE_COLO_HEADER = "x-mapable-edge-colo";
/** Shared secret stamp; only the Worker may set this. */
export const MAPABLE_EDGE_AUTH_HEADER = "x-mapable-edge-auth";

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

/** Client-controllable interop headers — always strip before re-stamping. */
const STRIP_CLIENT_INTEROP = [
  MAPABLE_EDGE_HEADER,
  MAPABLE_CLIENT_IP_HEADER,
  MAPABLE_EDGE_COLO_HEADER,
  MAPABLE_EDGE_AUTH_HEADER,
] as const;

export function stripHopByHopHeaders(headers: Headers): Headers {
  const next = new Headers(headers);
  // RFC 9110: remove headers named by Connection before dropping Connection itself.
  const connection = next.get("connection");
  if (connection) {
    for (const token of connection.split(",")) {
      const name = token.trim().toLowerCase();
      if (name) next.delete(name);
    }
  }
  for (const name of HOP_BY_HOP) {
    next.delete(name);
  }
  return next;
}

export function stripClientInteropHeaders(headers: Headers): Headers {
  const next = new Headers(headers);
  for (const name of STRIP_CLIENT_INTEROP) {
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
