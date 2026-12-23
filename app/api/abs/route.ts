import { TOOLS } from "@/lib/abs/abs-contract.mjs";
import { handleMcp } from "@/lib/abs/abs-mcp.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export function GET() {
  return Response.json({
    publisher: "Australian Bureau of Statistics",
    tools: TOOLS,
    explorer: "/accessibility-map/statistics",
    census: "/api/abs/census",
  });
}
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin)
    return new Response(null, { status: 403 });
  return handleMcp(request);
}
