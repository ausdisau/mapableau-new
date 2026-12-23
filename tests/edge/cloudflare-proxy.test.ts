import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { isEdgeNativePath } from "../../workers/mapable/src/edge-routes";
import {
  MAPABLE_CLIENT_IP_HEADER,
  MAPABLE_EDGE_AUTH_HEADER,
  MAPABLE_EDGE_COLO_HEADER,
  MAPABLE_EDGE_HEADER,
  MAPABLE_EDGE_VALUE,
  readClientIp,
  stripHopByHopHeaders,
} from "../../workers/mapable/src/headers";
import {
  buildOriginRequest,
  buildOriginTargetUrl,
  normalizeOriginUrl,
  rewriteUpstreamLocation,
  wouldProxyToSelf,
} from "../../workers/mapable/src/proxy";

describe("workers/mapable proxy helpers", () => {
  it("normalizes ORIGIN_URL to scheme + host", () => {
    expect(
      normalizeOriginUrl("https://mapableau-new-mapableau.vercel.app/foo"),
    ).toBe("https://mapableau-new-mapableau.vercel.app");
    expect(normalizeOriginUrl("not-a-url")).toBeNull();
    expect(normalizeOriginUrl("")).toBeNull();
  });

  it("guards against proxying to the same hostname", () => {
    expect(
      wouldProxyToSelf(
        "https://mapable.example.workers.dev/pilot",
        "https://mapableau-new-mapableau.vercel.app",
      ),
    ).toBe(false);
    expect(
      wouldProxyToSelf(
        "https://mapableau-new-mapableau.vercel.app/x",
        "https://mapableau-new-mapableau.vercel.app",
      ),
    ).toBe(true);
  });

  it("rejects protocol-relative paths that would rewrite the origin host", () => {
    const origin = "https://mapableau-new-mapableau.vercel.app";
    expect(
      buildOriginTargetUrl(
        "https://mapable.example.workers.dev//evil.example/collect",
        origin,
      ),
    ).toBeNull();
    // URL parser turns `/\\evil.example` into `//evil.example`.
    expect(
      buildOriginTargetUrl(
        "https://mapable.example.workers.dev/\\evil.example/collect",
        origin,
      ),
    ).toBeNull();
    expect(
      buildOriginRequest(
        new Request(
          "https://mapable.example.workers.dev//evil.example/collect",
        ),
        origin,
      ),
    ).toBeNull();
  });

  it("keeps /_edge paths on the Worker", () => {
    expect(isEdgeNativePath("/_edge/health")).toBe(true);
    expect(isEdgeNativePath("/api/health/live")).toBe(false);
  });

  it("builds an origin request with interop headers and strips client stamps", () => {
    const incoming = new Request(
      "https://mapable.example.workers.dev/api/health/edge?x=1",
      {
        method: "POST",
        headers: {
          "cf-connecting-ip": "203.0.113.50",
          cookie: "session=abc",
          connection: "keep-alive",
          origin: "https://mapable.example.workers.dev",
          referer: "https://mapable.example.workers.dev/providers",
          "x-mapable-edge": "spoofed",
          "x-mapable-client-ip": "1.2.3.4",
          "x-mapable-edge-auth": "attacker",
        },
        body: "{}",
      },
    );

    const upstream = buildOriginRequest(
      incoming,
      "https://mapableau-new-mapableau.vercel.app",
      { colo: "SYD" },
      "real-edge-secret",
    );

    expect(upstream).not.toBeNull();
    if (!upstream) return;

    expect(upstream.url).toBe(
      "https://mapableau-new-mapableau.vercel.app/api/health/edge?x=1",
    );
    expect(new URL(upstream.url).host).toBe(
      "mapableau-new-mapableau.vercel.app",
    );
    expect(upstream.headers.get("host")).toBe(
      "mapableau-new-mapableau.vercel.app",
    );
    expect(upstream.headers.get("x-forwarded-host")).toBe(
      "mapable.example.workers.dev",
    );
    expect(upstream.headers.get("origin")).toBe(
      "https://mapableau-new-mapableau.vercel.app",
    );
    expect(upstream.headers.get("referer")).toBe(
      "https://mapableau-new-mapableau.vercel.app/providers",
    );
    expect(upstream.headers.get(MAPABLE_EDGE_HEADER)).toBe(MAPABLE_EDGE_VALUE);
    expect(upstream.headers.get(MAPABLE_EDGE_COLO_HEADER)).toBe("SYD");
    expect(upstream.headers.get(MAPABLE_CLIENT_IP_HEADER)).toBe("203.0.113.50");
    expect(upstream.headers.get(MAPABLE_EDGE_AUTH_HEADER)).toBe(
      "real-edge-secret",
    );
    expect(upstream.headers.get("x-forwarded-for")).toBe("203.0.113.50");
    expect(upstream.headers.get("cookie")).toBe("session=abc");
    expect(upstream.headers.get("connection")).toBeNull();
  });

  it("rewrites upstream Location headers back to the Worker host", () => {
    expect(
      rewriteUpstreamLocation(
        "https://mapableau-new-mapableau.vercel.app/login",
        "https://mapableau-new-mapableau.vercel.app",
        "https://mapable.example.workers.dev/pilot",
      ),
    ).toBe("https://mapable.example.workers.dev/login");
    expect(
      rewriteUpstreamLocation(
        "https://evil.example/phish",
        "https://mapableau-new-mapableau.vercel.app",
        "https://mapable.example.workers.dev/pilot",
      ),
    ).toBe("https://evil.example/phish");
  });

  it("reads client IP from CF-Connecting-IP", () => {
    expect(
      readClientIp(new Headers({ "cf-connecting-ip": "203.0.113.7" })),
    ).toBe("203.0.113.7");
  });

  it("strips Connection-listed hop headers before forwarding", () => {
    const stripped = stripHopByHopHeaders(
      new Headers({
        connection: "x-hop, keep-alive",
        "x-hop": "local",
        cookie: "session=abc",
      }),
    );
    expect(stripped.get("connection")).toBeNull();
    expect(stripped.get("x-hop")).toBeNull();
    expect(stripped.get("keep-alive")).toBeNull();
    expect(stripped.get("cookie")).toBe("session=abc");
  });

  it("keeps Worker name mapable and keep_vars in wrangler configs", () => {
    const root = readFileSync(
      path.resolve(process.cwd(), "wrangler.toml"),
      "utf8",
    );
    const pkg = readFileSync(
      path.resolve(process.cwd(), "workers/mapable/wrangler.toml"),
      "utf8",
    );
    expect(root).toMatch(/name\s*=\s*"mapable"/);
    expect(pkg).toMatch(/name\s*=\s*"mapable"/);
    expect(root).toContain("workers/mapable/src/index.ts");
    expect(root).toMatch(/keep_vars\s*=\s*true/);
    expect(pkg).toMatch(/keep_vars\s*=\s*true/);
  });
});
