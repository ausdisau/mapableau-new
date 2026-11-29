/**
 * Cloudflare Worker ↔ Vercel origin header contract.
 * Keep names aligned with `workers/mapable/src/headers.ts`.
 */

export const MAPABLE_EDGE_HEADER = "x-mapable-edge";
export const MAPABLE_EDGE_VALUE = "cloudflare";
export const MAPABLE_CLIENT_IP_HEADER = "x-mapable-client-ip";
export const MAPABLE_EDGE_COLO_HEADER = "x-mapable-edge-colo";
export const MAPABLE_EDGE_AUTH_HEADER = "x-mapable-edge-auth";

export function isCloudflareEdgeRequest(
  headers: Headers,
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): boolean {
  if (headers.get(MAPABLE_EDGE_HEADER)?.toLowerCase() !== MAPABLE_EDGE_VALUE) {
    return false;
  }
  // Without a shared secret, the edge marker alone is spoofable on the public
  // Vercel origin — treat as not trusted for security-sensitive decisions.
  return edgeAuthMatches(headers, env);
}

export function edgeAuthMatches(
  headers: Headers,
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): boolean {
  const expected = env.MAPABLE_EDGE_PROXY_SECRET?.trim();
  if (!expected) return false;
  const provided = headers.get(MAPABLE_EDGE_AUTH_HEADER)?.trim();
  if (!provided || provided.length !== expected.length) return false;
  // Constant-time compare for equal-length secrets.
  let mismatch = 0;
  for (let i = 0; i < expected.length; i += 1) {
    mismatch |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
  }
  return mismatch === 0;
}

export function readMapAbleEdgeColo(headers: Headers): string | null {
  const colo = headers.get(MAPABLE_EDGE_COLO_HEADER)?.trim();
  return colo || null;
}

function resolvePlatformClientIp(headers: Headers): string | null {
  // Prefer platform-controlled headers (Vercel overwrites these).
  const vercel = headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercel) return vercel;

  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;

  const xff = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (xff) return xff;

  return null;
}

/**
 * Client IP for rate limits and audit.
 * Trust Worker-stamped `x-mapable-client-ip` only when the shared edge auth
 * secret matches. Otherwise use platform IP headers (never raw cf-connecting-ip
 * or unauthenticated custom headers — those are spoofable on direct Vercel hits).
 */
export function resolveClientIp(
  headers: Headers,
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): string | null {
  if (isCloudflareEdgeRequest(headers, env)) {
    const mapable = headers.get(MAPABLE_CLIENT_IP_HEADER)?.trim();
    if (mapable) return mapable;
  }

  return resolvePlatformClientIp(headers);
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
