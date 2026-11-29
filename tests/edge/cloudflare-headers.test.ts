import { describe, expect, it } from "vitest";

import {
  isCloudflareEdgeRequest,
  readMapAbleEdgeColo,
  resolveClientIp,
  resolveEdgeWorkerBaseUrl,
} from "@/lib/edge/cloudflare-headers";

const SECRET = "edge-proxy-secret-for-tests";

describe("cloudflare edge header helpers", () => {
  it("requires shared secret before trusting the edge marker", () => {
    const headers = new Headers({
      "x-mapable-edge": "cloudflare",
      "x-mapable-client-ip": "203.0.113.9",
    });
    expect(isCloudflareEdgeRequest(headers, {})).toBe(false);
    expect(
      isCloudflareEdgeRequest(headers, { MAPABLE_EDGE_PROXY_SECRET: SECRET }),
    ).toBe(false);
    headers.set("x-mapable-edge-auth", SECRET);
    expect(
      isCloudflareEdgeRequest(headers, { MAPABLE_EDGE_PROXY_SECRET: SECRET }),
    ).toBe(true);
  });

  it("ignores spoofed x-mapable-client-ip and cf-connecting-ip without auth", () => {
    const headers = new Headers({
      "x-mapable-client-ip": "203.0.113.9",
      "cf-connecting-ip": "198.51.100.1",
      "x-forwarded-for": "203.0.113.50",
      "x-real-ip": "203.0.113.50",
    });
    expect(resolveClientIp(headers, {})).toBe("203.0.113.50");
  });

  it("uses Worker client IP only when edge auth matches", () => {
    const headers = new Headers({
      "x-mapable-edge": "cloudflare",
      "x-mapable-edge-auth": SECRET,
      "x-mapable-client-ip": "203.0.113.9",
      "x-forwarded-for": "198.51.100.1",
    });
    expect(
      resolveClientIp(headers, { MAPABLE_EDGE_PROXY_SECRET: SECRET }),
    ).toBe("203.0.113.9");
  });

  it("prefers x-vercel-forwarded-for as platform IP", () => {
    expect(
      resolveClientIp(
        new Headers({
          "x-vercel-forwarded-for": "203.0.113.11, 10.0.0.1",
          "x-forwarded-for": "198.51.100.9",
        }),
        {},
      ),
    ).toBe("203.0.113.11");
  });

  it("reads colo and edge worker base URL", () => {
    expect(
      readMapAbleEdgeColo(new Headers({ "x-mapable-edge-colo": "SYD" })),
    ).toBe("SYD");
    expect(
      resolveEdgeWorkerBaseUrl({
        MAPABLE_EDGE_WORKER_URL: "https://mapable.example.workers.dev/path",
      }),
    ).toBe("https://mapable.example.workers.dev");
    expect(resolveEdgeWorkerBaseUrl({})).toBeNull();
  });
});
