/**
 * Cloudflare Worker ↔ Vercel origin header contract.
 * Keep names aligned with `workers/mapable/src/headers.ts`.
 */

export const MAPABLE_EDGE_HEADER = "x-mapable-edge";
export const MAPABLE_EDGE_VALUE = "cloudflare";
export const MAPABLE_CLIENT_IP_HEADER = "x-mapable-client-ip";
export const MAPABLE_EDGE_COLO_HEADER = "x-mapable-edge-colo";

export function isCloudflareEdgeRequest(headers: Headers): boolean {
  return headers.get(MAPABLE_EDGE_HEADER)?.toLowerCase() === MAPABLE_EDGE_VALUE;
}

export function readMapAbleEdgeColo(headers: Headers): string | null {
  const colo = headers.get(MAPABLE_EDGE_COLO_HEADER)?.trim();
  return colo || null;
}

/**
 * Prefer the Worker-stamped client IP, then Cloudflare / proxy headers.
 */
export function resolveClientIp(headers: Headers): string | null {
  const mapable = headers.get(MAPABLE_CLIENT_IP_HEADER)?.trim();
  if (mapable) return mapable;

  const cf = headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;

  const xff = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (xff) return xff;

  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;

  return null;
}

/**
 * Optional URL of the Cloudflare Worker for Vercel → edge callbacks.
 * Set `MAPABLE_EDGE_WORKER_URL` on Vercel when the Worker is reachable
 * (workers.dev or a custom hostname). Never invent a production URL.
 */
export function resolveEdgeWorkerBaseUrl(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): string | null {
  const raw = env.MAPABLE_EDGE_WORKER_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
}
