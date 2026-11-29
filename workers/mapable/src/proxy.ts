import {
  MAPABLE_CLIENT_IP_HEADER,
  MAPABLE_EDGE_AUTH_HEADER,
  MAPABLE_EDGE_COLO_HEADER,
  MAPABLE_EDGE_HEADER,
  MAPABLE_EDGE_VALUE,
  readClientIp,
  stripClientInteropHeaders,
  stripHopByHopHeaders,
} from "./headers";

export type ProxyEnv = {
  ORIGIN_URL?: string;
  /** Optional shared secret; when set, stamped on proxied requests for origin trust. */
  MAPABLE_EDGE_PROXY_SECRET?: string;
};

export type ProxyCfProperties = {
  colo?: string;
};

export function normalizeOriginUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  // Origin base only — path/query on ORIGIN_URL are ignored.
  return `${url.protocol}//${url.host}`;
}

export function wouldProxyToSelf(
  requestUrl: string,
  originBase: string,
): boolean {
  const incoming = new URL(requestUrl);
  const origin = new URL(originBase);
  return incoming.hostname === origin.hostname;
}

/**
 * Build an origin URL that cannot leave ORIGIN_URL's host.
 * Rejects protocol-relative paths (`//evil` / `/\\evil`) that would rewrite the host
 * when passed to `new URL(path, base)`.
 */
export function buildOriginTargetUrl(
  requestUrl: string,
  originBase: string,
): URL | null {
  const incoming = new URL(requestUrl);
  const path = incoming.pathname;
  // Protocol-relative / host-rewriting paths (incl. `/\\host` after URL normalize).
  if (!path.startsWith("/") || path.startsWith("//")) {
    return null;
  }

  const origin = new URL(
    originBase.endsWith("/") ? originBase : `${originBase}/`,
  );
  const target = new URL(origin.toString());
  target.pathname = path;
  target.search = incoming.search;

  if (target.protocol !== origin.protocol || target.host !== origin.host) {
    return null;
  }
  return target;
}

/**
 * Browser Origin/Referer use the Worker hostname; Vercel same-origin checks
 * compare against request.url (the upstream host). Translate when the browser
 * origin matches the public Worker URL.
 */
export function translateBrowserOriginHeaders(
  headers: Headers,
  publicRequestUrl: string,
  upstreamOriginBase: string,
): void {
  let publicOrigin: string;
  let upstreamOrigin: string;
  try {
    publicOrigin = new URL(publicRequestUrl).origin;
    upstreamOrigin = new URL(upstreamOriginBase).origin;
  } catch {
    return;
  }

  const originHeader = headers.get("origin");
  if (originHeader) {
    try {
      if (new URL(originHeader).origin === publicOrigin) {
        headers.set("origin", upstreamOrigin);
      }
    } catch {
      // leave invalid Origin untouched
    }
  }

  const referer = headers.get("referer");
  if (referer) {
    try {
      const ref = new URL(referer);
      if (ref.origin === publicOrigin) {
        const upstream = new URL(upstreamOriginBase);
        ref.protocol = upstream.protocol;
        ref.host = upstream.host;
        headers.set("referer", ref.toString());
      }
    } catch {
      // leave invalid Referer untouched
    }
  }
}

/**
 * Rewrite absolute Location headers that point at the upstream origin back to
 * the public Worker hostname so sessions stay on the edge host.
 */
export function rewriteUpstreamLocation(
  location: string,
  upstreamOriginBase: string,
  publicRequestUrl: string,
): string {
  try {
    const upstream = new URL(upstreamOriginBase);
    const pub = new URL(publicRequestUrl);
    const loc = new URL(location, upstreamOriginBase);
    if (loc.host !== upstream.host) return location;
    loc.protocol = pub.protocol;
    loc.host = pub.host;
    return loc.toString();
  } catch {
    return location;
  }
}

/**
 * Build the upstream Request for the Vercel (or other) origin.
 * Pure aside from Request construction — unit-tested without a Worker runtime.
 * Returns null when the path would escape the configured origin host.
 */
export function buildOriginRequest(
  request: Request,
  originBase: string,
  cf?: ProxyCfProperties,
  edgeProxySecret?: string,
): Request | null {
  const target = buildOriginTargetUrl(request.url, originBase);
  if (!target) return null;

  const incoming = new URL(request.url);
  const origin = new URL(originBase);

  let headers = stripHopByHopHeaders(request.headers);
  headers = stripClientInteropHeaders(headers);
  headers.set("host", origin.host);
  headers.set("x-forwarded-host", incoming.host);
  headers.set(
    "x-forwarded-proto",
    incoming.protocol.replace(":", "") || "https",
  );

  translateBrowserOriginHeaders(headers, request.url, originBase);

  const clientIp = readClientIp(request.headers);
  if (clientIp) {
    headers.set(MAPABLE_CLIENT_IP_HEADER, clientIp);
    headers.set("x-forwarded-for", clientIp);
  }

  headers.set(MAPABLE_EDGE_HEADER, MAPABLE_EDGE_VALUE);
  if (cf?.colo) {
    headers.set(MAPABLE_EDGE_COLO_HEADER, cf.colo);
  }
  const secret = edgeProxySecret?.trim();
  if (secret) {
    headers.set(MAPABLE_EDGE_AUTH_HEADER, secret);
  }

  const method = request.method.toUpperCase();
  const init: RequestInit = {
    method,
    headers,
    redirect: "manual",
  };

  if (method !== "GET" && method !== "HEAD") {
    init.body = request.body;
    // Required when forwarding a streamed body in the Workers runtime.
    (init as RequestInit & { duplex?: string }).duplex = "half";
  }

  return new Request(target.toString(), init);
}

export function annotateOriginResponse(
  response: Response,
  publicRequestUrl: string,
  upstreamOriginBase: string,
  cf?: ProxyCfProperties,
): Response {
  const headers = stripHopByHopHeaders(response.headers);
  headers.set(MAPABLE_EDGE_HEADER, MAPABLE_EDGE_VALUE);
  if (cf?.colo) {
    headers.set(MAPABLE_EDGE_COLO_HEADER, cf.colo);
  }

  const location = headers.get("location");
  if (location) {
    headers.set(
      "location",
      rewriteUpstreamLocation(location, upstreamOriginBase, publicRequestUrl),
    );
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function proxyToOrigin(
  request: Request,
  env: ProxyEnv,
  cf?: ProxyCfProperties,
): Promise<Response> {
  const originBase = normalizeOriginUrl(env.ORIGIN_URL);
  if (!originBase) {
    return Response.json(
      {
        status: "misconfigured",
        error: "ORIGIN_URL is not set on Worker mapable",
        hint: "Set ORIGIN_URL to a Vercel hostname that is NOT routed to this Worker (e.g. *.vercel.app).",
      },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }

  if (wouldProxyToSelf(request.url, originBase)) {
    return Response.json(
      {
        status: "loop_guard",
        error: "ORIGIN_URL hostname matches this Worker host",
        hint: "Point ORIGIN_URL at a Vercel-only hostname (*.vercel.app), not a host routed to this Worker.",
      },
      { status: 508, headers: { "cache-control": "no-store" } },
    );
  }

  const upstream = buildOriginRequest(
    request,
    originBase,
    cf,
    env.MAPABLE_EDGE_PROXY_SECRET,
  );
  if (!upstream) {
    return Response.json(
      {
        status: "bad_request",
        error: "path_not_allowed",
      },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  const response = await fetch(upstream);
  return annotateOriginResponse(response, request.url, originBase, cf);
}
