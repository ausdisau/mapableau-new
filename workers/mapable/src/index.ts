import { handleEdgeRoute } from "./edge-routes";
import { proxyToOrigin, type ProxyEnv } from "./proxy";

/**
 * MapAble edge Worker — coexists with Vercel.
 *
 * - `/_edge/*` stays on Cloudflare (health / diagnostics).
 * - Everything else reverse-proxies to `ORIGIN_URL` (Vercel Next.js).
 *
 * Apex DNS can remain on Vercel; attach this Worker via workers.dev,
 * a subdomain route, or (later) an apex route without migrating the app.
 */
type WorkerRequest = Request & {
  cf?: { colo?: string; country?: string; httpProtocol?: string };
};

const worker = {
  async fetch(
    request: WorkerRequest,
    env: ProxyEnv,
    _ctx: { waitUntil(promise: Promise<unknown>): void },
  ): Promise<Response> {
    const edge = handleEdgeRoute(request, env, request.cf);
    if (edge) return edge;

    return proxyToOrigin(request, env, {
      colo: request.cf?.colo,
    });
  },
};

export default worker;
