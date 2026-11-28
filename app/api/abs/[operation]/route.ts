import { ConnectorError } from "@/lib/abs/abs-contract.mjs";
import { runTool } from "@/lib/abs/abs-mcp.mjs";
import { censusComparison, parseAreaCodes, sourceMode } from "@/lib/abs/census";
import { absErrorResponse, queryArguments } from "@/lib/abs/http";
import { allowedPlacesOrigin } from "@/lib/places/integration";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(
  request: Request,
  context: { params: Promise<{ operation: string }> },
) {
  const { operation } = await context.params;
  const url = new URL(request.url);
  const query = url.searchParams;
  const suppliedOrigin = request.headers.get("origin");
  const origin = allowedPlacesOrigin(suppliedOrigin, url.origin);
  if (suppliedOrigin && !origin)
    return new Response(null, { status: 403, headers: { Vary: "Origin" } });
  try {
    let result;
    if (operation === "census") {
      for (const key of query.keys()) {
        if (
          !["areas", "source_mode"].includes(key) ||
          query.getAll(key).length !== 1
        ) {
          throw new ConnectorError(
            "invalid_input",
            "Unknown or repeated Census filter.",
          );
        }
      }
      result = await censusComparison(
        parseAreaCodes(query.get("areas") ?? undefined),
        sourceMode(query.get("source_mode") ?? undefined),
      );
    } else {
      result = await runTool(operation, queryArguments(operation, query));
    }
    return Response.json(result, {
      headers: {
        Vary: "Origin",
        ...(origin ? { "Access-Control-Allow-Origin": origin } : {}),
        "Cache-Control":
          query.get("source_mode") === "live_only"
            ? "no-store"
            : "public, max-age=0, s-maxage=300",
      },
    });
  } catch (error) {
    const response = absErrorResponse(error);
    response.headers.set("Vary", "Origin");
    if (origin) response.headers.set("Access-Control-Allow-Origin", origin);
    return response;
  }
}
