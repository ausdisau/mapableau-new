import { describe, expect, it } from "vitest";

import {
  isCloudflareEdgeRequest,
  readMapAbleEdgeColo,
  resolveClientIp,
  resolveEdgeWorkerBaseUrl,
} from "@/lib/edge/cloudflare-headers";

describe("cloudflare edge header helpers", () => {
  it("detects Worker-proxied requests", () => {
    const headers = new Headers({ "x-mapable-edge": "cloudflare" });
    expect(isCloudflareEdgeRequest(headers)).toBe(true);
    expect(isCloudflareEdgeRequest(new Headers())).toBe(false);
  });

  it("prefers x-mapable-client-ip over x-forwarded-for", () => {
    const headers = new Headers({
      "x-mapable-client-ip": "203.0.113.9",
      "x-forwarded-for": "198.51.100.1, 203.0.113.9",
    });
    expect(resolveClientIp(headers)).toBe("203.0.113.9");
  });

  it("falls back through cf-connecting-ip then xff", () => {
    expect(
      resolveClientIp(new Headers({ "cf-connecting-ip": "203.0.113.10" })),
    ).toBe("203.0.113.10");
    expect(
      resolveClientIp(
        new Headers({ "x-forwarded-for": "203.0.113.11, 10.0.0.1" }),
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
