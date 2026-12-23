import { normalizeOriginUrl, type ProxyEnv } from "./proxy";

export type EdgeCfSnapshot = {
  colo?: string;
  country?: string;
  httpProtocol?: string;
};

export function isEdgeNativePath(pathname: string): boolean {
  return pathname === "/_edge" || pathname.startsWith("/_edge/");
}

export function handleEdgeRoute(
  request: Request,
  env: ProxyEnv,
  cf?: EdgeCfSnapshot,
): Response | null {
  const url = new URL(request.url);
  if (!isEdgeNativePath(url.pathname)) return null;

  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { allow: "GET, HEAD", "cache-control": "no-store" },
    });
  }

  const originConfigured = Boolean(normalizeOriginUrl(env.ORIGIN_URL));

  if (url.pathname === "/_edge/health" || url.pathname === "/_edge") {
    const body = {
      status: "ok",
      worker: "mapable",
      originConfigured,
      role: "cloudflare-edge-proxy",
    };
    return Response.json(body, {
      status: 200,
      headers: { "cache-control": "no-store" },
    });
  }

  if (url.pathname === "/_edge/whoami") {
    const body = {
      status: "ok",
      worker: "mapable",
      colo: cf?.colo ?? null,
      country: cf?.country ?? null,
      httpProtocol: cf?.httpProtocol ?? null,
      originConfigured,
    };
    return Response.json(body, {
      status: 200,
      headers: { "cache-control": "no-store" },
    });
  }

  return Response.json(
    { status: "not_found", path: url.pathname },
    { status: 404, headers: { "cache-control": "no-store" } },
  );
}
