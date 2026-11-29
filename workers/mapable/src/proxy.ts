import {
  MAPABLE_CLIENT_IP_HEADER,
  MAPABLE_EDGE_COLO_HEADER,
  MAPABLE_EDGE_HEADER,
  MAPABLE_EDGE_VALUE,
  readClientIp,
  stripHopByHopHeaders,
} from "./headers";

export type ProxyEnv = {
  ORIGIN_URL?: string;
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
 * Build the upstream Request for the Vercel (or other) origin.
 * Pure aside from Request construction — unit-tested without a Worker runtime.
 */
export function buildOriginRequest(
  request: Request,
  originBase: string,
  cf?: ProxyCfProperties,
): Request {
  const incoming = new URL(request.url);
  const target = new URL(
    `${incoming.pathname}${incoming.search}`,
    originBase.endsWith("/") ? originBase : `${originBase}/`,
  );
  const origin = new URL(originBase);

  const headers = stripHopByHopHeaders(request.headers);
  headers.set("host", origin.host);
  headers.set("x-forwarded-host", incoming.host);
  headers.set(
    "x-forwarded-proto",
    incoming.protocol.replace(":", "") || "https",
  );

  const clientIp = readClientIp(request.headers);
  if (clientIp) {
    headers.set(MAPABLE_CLIENT_IP_HEADER, clientIp);
    headers.set("x-forwarded-for", clientIp);
  }

  headers.set(MAPABLE_EDGE_HEADER, MAPABLE_EDGE_VALUE);
  if (cf?.colo) {
    headers.set(MAPABLE_EDGE_COLO_HEADER, cf.colo);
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
  cf?: ProxyCfProperties,
): Response {
  const headers = stripHopByHopHeaders(response.headers);
  headers.set(MAPABLE_EDGE_HEADER, MAPABLE_EDGE_VALUE);
  if (cf?.colo) {
    headers.set(MAPABLE_EDGE_COLO_HEADER, cf.colo);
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
        hint: "Set ORIGIN_URL to the Vercel deployment origin (HTTPS).",
      },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }

  if (wouldProxyToSelf(request.url, originBase)) {
    return Response.json(
      {
        status: "loop_guard",
        error: "ORIGIN_URL hostname matches this Worker host",
      },
      { status: 508, headers: { "cache-control": "no-store" } },
    );
  }

  const upstream = buildOriginRequest(request, originBase, cf);
  const response = await fetch(upstream);
  return annotateOriginResponse(response, cf);
}
