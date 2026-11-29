import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  MAPABLE_CLIENT_IP_HEADER,
  MAPABLE_EDGE_COLO_HEADER,
  MAPABLE_EDGE_HEADER,
  MAPABLE_EDGE_VALUE,
  readClientIp,
} from "../../workers/mapable/src/headers";
import { isEdgeNativePath } from "../../workers/mapable/src/edge-routes";
import {
  buildOriginRequest,
  normalizeOriginUrl,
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

  it("keeps /_edge paths on the Worker", () => {
    expect(isEdgeNativePath("/_edge/health")).toBe(true);
    expect(isEdgeNativePath("/api/health/live")).toBe(false);
  });

  it("builds an origin request with interop headers", () => {
    const incoming = new Request(
      "https://mapable.example.workers.dev/api/health/edge?x=1",
      {
        method: "GET",
        headers: {
          "cf-connecting-ip": "203.0.113.50",
          cookie: "session=abc",
          connection: "keep-alive",
        },
      },
    );

    const upstream = buildOriginRequest(
      incoming,
      "https://mapableau-new-mapableau.vercel.app",
      { colo: "SYD" },
    );

    expect(upstream.url).toBe(
      "https://mapableau-new-mapableau.vercel.app/api/health/edge?x=1",
    );
    expect(upstream.headers.get("host")).toBe(
      "mapableau-new-mapableau.vercel.app",
    );
    expect(upstream.headers.get("x-forwarded-host")).toBe(
      "mapable.example.workers.dev",
    );
    expect(upstream.headers.get(MAPABLE_EDGE_HEADER)).toBe(MAPABLE_EDGE_VALUE);
    expect(upstream.headers.get(MAPABLE_EDGE_COLO_HEADER)).toBe("SYD");
    expect(upstream.headers.get(MAPABLE_CLIENT_IP_HEADER)).toBe("203.0.113.50");
    expect(upstream.headers.get("x-forwarded-for")).toBe("203.0.113.50");
    expect(upstream.headers.get("cookie")).toBe("session=abc");
    expect(upstream.headers.get("connection")).toBeNull();
  });

  it("reads client IP from CF-Connecting-IP", () => {
    expect(
      readClientIp(new Headers({ "cf-connecting-ip": "203.0.113.7" })),
    ).toBe("203.0.113.7");
  });

  it("keeps Worker name mapable in both wrangler configs", () => {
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
  });
});
