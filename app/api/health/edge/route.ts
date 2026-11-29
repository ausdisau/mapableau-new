import { NextResponse } from "next/server";

import {
  isCloudflareEdgeRequest,
  readMapAbleEdgeColo,
  resolveEdgeWorkerBaseUrl,
} from "@/lib/edge/cloudflare-headers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Edge interop probe — reports whether this request arrived via the
 * Cloudflare `mapable` Worker proxy. Does not contact Cloudflare or
 * expose secrets. Pair with Worker `GET /_edge/health`.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const viaCloudflareEdge = isCloudflareEdgeRequest(
    request.headers,
    process.env,
  );
  return NextResponse.json(
    {
      status: "ok",
      viaCloudflareEdge,
      colo: viaCloudflareEdge ? readMapAbleEdgeColo(request.headers) : null,
      edgeWorkerConfigured: Boolean(resolveEdgeWorkerBaseUrl()),
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
